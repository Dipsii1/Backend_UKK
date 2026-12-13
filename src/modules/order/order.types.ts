export type MyOrderStatus = "pending" | "paid" | "expired" | "cancelled" | "refunded";

export type MyOrderEvent = {
  id: bigint;
  title: string;
  start_at: Date;
  banner: string | null;
  thumbnail: string | null;
  venue: { name: string };
};

export type MyOrder = {
  id: bigint;
  order_number: string;
  status: MyOrderStatus;
  subtotal: number;
  discount: number;
  service_fee: number;
  total: number;
  expired_at: Date | null;
  created_at: Date;
  items: {
    quantity: number;
    price: number;
    subtotal: number;
    ticket_type: { id: bigint; name: string };
    event: MyOrderEvent;
  }[];
  // Transaksi Midtrans terakhir; null bila belum pernah berhasil di-charge.
  payment: {
    method: string | null;
    status: string;
    va_number: string | null;
    qr_url: string | null;
    deeplink_url: string | null;
  } | null;
};

export type MyOrderListResult = {
  data: MyOrder[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};
