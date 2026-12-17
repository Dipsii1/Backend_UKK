import { PaymentRepository } from "./payment.repository.js";
import { midtrans, type PaymentMethod } from "../../utils/midtrans.js";
import { emitToAll, emitToUser } from "../../lib/socket.js";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../utils/app-error.js";
import { midtransNotificationSchema } from "./payment.validation.js";
import type { MidtransNotification, PaymentRules, PaymentStatusValue, PaymentTarget } from "./payment.types.js";
import type { NotificationService } from "../notification/notification.service.js";

// custom_expiry dihitung per menit; beri ruang 1 menit agar pembeli sempat membayar sebelum order kadaluarsa.
const MIN_PAY_WINDOW_MS = 60_000;

const TRANSITIONS: Partial<Record<PaymentStatusValue, PaymentStatusValue[]>> = {
  pending: ["settlement", "failed", "cancelled", "expired"],
  settlement: ["refunded"],
};

const toCents = (value: { toString(): string } | number) => Math.round(Number(value.toString()) * 100);

export const paymentRules: PaymentRules = {
  isPayable(order, now) {
    return (
      order.status === "pending" &&
      order.expired_at !== null &&
      order.expired_at.getTime() - now.getTime() >= MIN_PAY_WINDOW_MS
    );
  },

  // shortcut: Midtrans IDR hanya menerima integer, total dibulatkan ke rupiah; ubah cartRules agar total bulat jika selisih ini jadi masalah.
  grossAmount(order) {
    return Math.round(Number(order.total.toString()));
  },

  canTransition(from, to) {
    return TRANSITIONS[from]?.includes(to) ?? false;
  },
};

export const mapMidtransStatus = (notification: MidtransNotification): PaymentTarget | null => {
  switch (notification.transaction_status) {
    case "settlement":
      return notification.status_code === "200" ? { payment: "settlement", order: "paid" } : null;
    case "capture":
      // Capture kartu hanya sah bila lolos fraud detection; "challenge" masih menunggu review.
      if (notification.status_code !== "200") return null;
      return notification.fraud_status === "accept"
        ? { payment: "settlement", order: "paid" }
        : { payment: "pending", order: "pending" };
    case "pending":
      return { payment: "pending", order: "pending" };
    case "deny":
    case "failure":
      return { payment: "failed", order: "cancelled" };
    case "cancel":
      return { payment: "cancelled", order: "cancelled" };
    case "expire":
      return { payment: "expired", order: "expired" };
    case "refund":
      return { payment: "refunded", order: "refunded" };
    default:
      return null; // partial_refund, authorize, dll: dicatat saja.
  }
};

type Reserved = Extract<Awaited<ReturnType<PaymentRepository["reserve"]>>, { payment: unknown }>;

const serialize = (payment: Reserved["payment"], order: Reserved["order"]) => ({
  payment_id: payment.public_id,
  order_id: order.id,
  order_number: order.order_number,
  gross_amount: Number(payment.gross_amount),
  status: payment.status,
  payment_method: payment.payment_method,
  va_number: payment.va_number,
  qr_url: payment.qr_url,
  deeplink_url: payment.deeplink_url,
  expired_at: order.expired_at,
});

const serializeStatus = (order: { order_number: string; status: string; payments: { status: string }[] }) => ({
  order_number: order.order_number,
  order_status: order.status,
  payment_status: order.payments[0]?.status ?? null,
});

export class PaymentService {
  constructor(
    private readonly paymentRepo: PaymentRepository = new PaymentRepository(paymentRules),
    private readonly gateway: Pick<typeof midtrans, "createCharge" | "isValidSignature" | "getStatus"> = midtrans,
    private readonly notificationService?: NotificationService,
  ) {}

  private async notifyOrderStatus(userId: bigint, orderId: bigint, orderNumber: string, target: PaymentTarget, lateSettlement = false) {
    if (!this.notificationService || target.order === "pending") return;
    try {
      await this.notificationService.dispatchOrderStatus(userId, orderId, orderNumber, target.order, lateSettlement);
    } catch (error) {
      // Notifikasi gagal tidak boleh membuat Midtrans mengulang transisi pembayaran yang sudah tersimpan.
      console.error("Gagal mengirim notifikasi status pesanan:", error instanceof Error ? error.message : String(error));
    }
  }

  async createTransaction(userId: bigint, orderId: bigint, method: PaymentMethod) {
    const result = await this.paymentRepo.reserve(orderId, userId);
    if (result.reason === "not_found") throw new NotFoundError("Order tidak ditemukan");
    if (result.reason === "not_payable") throw new ConflictError("Order tidak dapat dibayar atau sudah kadaluarsa");

    const { order, payment, now } = result;
    if (result.reason === "exists") {
      // Order Midtrans hanya bisa di-charge sekali, jadi transaksi pending yang ada dikembalikan walau metode berbeda.
      if (!payment.provider_transaction_id) throw new ConflictError("Transaksi pembayaran sedang diproses");
      return { created: false, data: serialize(payment, order) };
    }

    let charge;
    try {
      charge = await this.gateway.createCharge({
        orderId: order.order_number,
        grossAmount: Number(payment.gross_amount),
        method,
        expiresAt: order.expired_at!,
        now,
      });
    } catch (error) {
      // Lepas slot agar pembeli bisa mencoba lagi.
      await this.paymentRepo.deletePayment(payment.id);
      throw error;
    }

    const saved = await this.paymentRepo.saveCharge(payment.id, method, charge);
    return { created: true, data: serialize(saved, order) };
  }

  async handleNotification(notification: MidtransNotification) {
    const { order_id, status_code, gross_amount, signature_key } = notification;
    if (!this.gateway.isValidSignature(order_id, status_code, gross_amount, signature_key)) {
      throw new ForbiddenError("Signature notifikasi tidak valid");
    }

    const payment = await this.paymentRepo.findByOrderNumber(order_id);
    if (!payment) throw new NotFoundError("Transaksi pembayaran tidak ditemukan");

    if (toCents(gross_amount) !== toCents(payment.gross_amount)) {
      await this.paymentRepo.logNotification(payment.id, notification);
      throw new ValidationError("gross_amount tidak sesuai dengan transaksi");
    }

    const target = mapMidtransStatus(notification);
    const result = await this.paymentRepo.applyNotification(payment, notification, target);
    // Dikirim setelah transaksi commit agar aplikasi buyer langsung refresh order & e-ticket.
    if (result === "applied" && target) {
      emitToUser(payment.order.user_id, "order:updated", {
        order_number: order_id,
        order_status: target.order,
        payment_status: target.payment,
      });
      if (["paid", "expired", "cancelled"].includes(target.order)) {
        const seats = await this.paymentRepo.findSeatIdsByOrder(payment.order_id);
        const byMap = new Map<bigint, typeof seats>();
        for (const seat of seats) byMap.set(seat.seat.seat_map_id, [...(byMap.get(seat.seat.seat_map_id) ?? []), seat]);
        for (const [seatMapId, items] of byMap) emitToAll("seat:status-changed", { seat_map_id: seatMapId, seats: items.map((seat) => ({ id: seat.seat_id, status: seat.seat.status })) });
      }
    }
    if (target && (result === "applied" || result === "late_settlement")) {
      await this.notifyOrderStatus(payment.order.user_id, payment.order_id, order_id, target, result === "late_settlement");
    }
    return { result };
  }

  // Status dari Midtrans diproses lewat jalur notifikasi yang sama, jadi signature dan gross_amount tetap diverifikasi.
  private async syncFromGateway(orderNumber: string) {
    const status = await this.gateway.getStatus(orderNumber);
    if (!status) return;
    const parsed = midtransNotificationSchema.safeParse(status);
    if (!parsed.success) throw new AppError(502, "PAYMENT_GATEWAY_ERROR", "Status pembayaran dari Midtrans tidak valid");
    // Masih pending: tidak ada yang berubah, jangan kunci ticket_types dan tulis payment_logs tiap menit.
    if (parsed.data.transaction_status === "pending") return;
    await this.handleNotification(parsed.data);
  }

  // Dipanggil client setelah buyer selesai membayar, agar status tetap benar walau HTTP notification tidak sampai.
  async syncTransaction(userId: bigint, orderId: bigint) {
    const order = await this.paymentRepo.findOwnedOrder(orderId, userId);
    if (!order) throw new NotFoundError("Order tidak ditemukan");
    if (!["pending", "expired"].includes(order.status) || !order.payments[0]?.provider_transaction_id) return serializeStatus(order);

    await this.syncFromGateway(order.order_number);
    return serializeStatus((await this.paymentRepo.findOwnedOrder(orderId, userId))!);
  }

  // Job berkala: cek ke Midtrans order pending/kedaluwarsa dengan transaksi yang belum final.
  async syncPendingPayments() {
    for (const orderNumber of await this.paymentRepo.findOrdersToSync()) {
      await this.syncFromGateway(orderNumber).catch((error) => console.error(`Gagal sinkron pembayaran ${orderNumber}:`, error));
    }
  }
}
