import type { OrderNotificationStatus } from "./notification.types.js";

export function getOrderNotificationCopy(status: OrderNotificationStatus, orderNumber: string, lateSettlement = false) {
  if (lateSettlement) {
    return {
      title: "Pembayaran terlambat",
      message: `Pembayaran untuk pesanan ${orderNumber} masuk setelah pesanan kedaluwarsa. Hubungi bantuan Tixo untuk tindak lanjut.`,
      type: "payment" as const,
    };
  }

  if (status === "created") {
    return {
      title: "Pesanan dibuat",
      message: `Pesanan ${orderNumber} menunggu pembayaran. Selesaikan pembayaran sebelum batas waktunya.`,
      type: "order" as const,
    };
  }
  if (status === "paid") {
    return {
      title: "Pembayaran berhasil",
      message: `Pembayaran pesanan ${orderNumber} berhasil. E-tiketmu sudah terbit.`,
      type: "payment" as const,
    };
  }
  if (status === "expired") {
    return {
      title: "Pesanan kedaluwarsa",
      message: `Waktu pembayaran pesanan ${orderNumber} sudah habis.`,
      type: "order" as const,
    };
  }
  if (status === "cancelled") {
    return {
      title: "Pesanan dibatalkan",
      message: `Pembayaran pesanan ${orderNumber} dibatalkan.`,
      type: "order" as const,
    };
  }
  return {
    title: "Pembayaran dikembalikan",
    message: `Pembayaran pesanan ${orderNumber} sudah dikembalikan.`,
    type: "payment" as const,
  };
}
