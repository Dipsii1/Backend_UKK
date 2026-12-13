import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
import { AppError } from "./app-error.js";

export const PAYMENT_METHODS = ["bca_va", "bni_va", "bri_va", "permata_va", "qris", "gopay"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface ChargeInput {
  orderId: string;
  grossAmount: number;
  method: PaymentMethod;
  expiresAt: Date;
  now: Date;
}

export interface ChargeResult {
  transaction_id: string;
  va_number: string | null;
  qr_url: string | null;
  deeplink_url: string | null;
}

interface ChargeResponse {
  status_code?: string;
  transaction_id?: string;
  va_numbers?: { va_number: string }[];
  permata_va_number?: string;
  actions?: { name: string; url: string }[];
}

const serverKey = (): string => {
  if (!env.MIDTRANS_SERVER_KEY) throw new AppError(503, "PAYMENT_UNAVAILABLE", "Pembayaran belum dikonfigurasi");
  return env.MIDTRANS_SERVER_KEY;
};

// Midtrans meminta waktu WIB dengan format "yyyy-MM-dd HH:mm:ss +0700".
const toWib = (date: Date) =>
  new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 19).replace("T", " ") + " +0700";

export const midtrans = {
  async createCharge(input: ChargeInput): Promise<ChargeResult> {
    const base = env.MIDTRANS_IS_PRODUCTION ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com";
    const bank = input.method.endsWith("_va") ? input.method.slice(0, -3) : null;
    const response = await fetch(`${base}/v2/charge`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Basic ${Buffer.from(`${serverKey()}:`).toString("base64")}`,
      },
      body: JSON.stringify({
        payment_type: bank ? "bank_transfer" : input.method,
        transaction_details: { order_id: input.orderId, gross_amount: input.grossAmount },
        ...(bank && { bank_transfer: { bank } }),
        // Transaksi kadaluarsa bersamaan dengan order, agar pembayaran tidak terjadi setelah stok dilepas.
        custom_expiry: {
          order_time: toWib(input.now),
          expiry_duration: Math.floor((input.expiresAt.getTime() - input.now.getTime()) / 60_000),
          unit: "minute",
        },
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);

    // Midtrans bisa membalas HTTP 200 dengan status_code gagal di body; transaksi baru sah bila status_code "201".
    const data = (await response?.json().catch(() => null)) as ChargeResponse | null;
    if (!response?.ok || data?.status_code !== "201" || !data.transaction_id) {
      throw new AppError(502, "PAYMENT_GATEWAY_ERROR", "Gagal membuat transaksi pembayaran");
    }
    const action = (name: string) => data.actions?.find((item) => item.name === name)?.url ?? null;
    return {
      transaction_id: data.transaction_id,
      va_number: data.va_numbers?.[0]?.va_number ?? data.permata_va_number ?? null,
      qr_url: action("generate-qr-code"),
      deeplink_url: action("deeplink-redirect"),
    };
  },

  // Status API dipakai bila HTTP notification tidak sampai (mis. server lokal). null = transaksi belum ada di Midtrans.
  // Respons membawa signature_key sama seperti notifikasi.
  async getStatus(orderId: string): Promise<unknown | null> {
    const base = env.MIDTRANS_IS_PRODUCTION ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com";
    const response = await fetch(`${base}/v2/${encodeURIComponent(orderId)}/status`, {
      headers: { Accept: "application/json", Authorization: `Basic ${Buffer.from(`${serverKey()}:`).toString("base64")}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { status_code?: string } | null;
    if (data?.status_code === "404") return null;
    if (!response?.ok || !data) throw new AppError(502, "PAYMENT_GATEWAY_ERROR", "Gagal mengambil status pembayaran");
    return data;
  },

  // signature_key = SHA512(order_id + status_code + gross_amount + ServerKey)
  isValidSignature(orderId: string, statusCode: string, grossAmount: string, signature: string): boolean {
    const expected = createHash("sha512").update(orderId + statusCode + grossAmount + serverKey()).digest();
    const received = Buffer.from(signature, "hex");
    return received.length === expected.length && timingSafeEqual(received, expected);
  },
};
