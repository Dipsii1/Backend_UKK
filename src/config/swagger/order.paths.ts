const auth = [{ bearerAuth: [] }];

const myOrder = {
  type: "object",
  properties: {
    id: { type: "string", example: "9" },
    order_number: { type: "string", example: "ORD-3f1c..." },
    status: { type: "string", enum: ["pending", "paid", "expired", "cancelled", "refunded"] },
    subtotal: { type: "number", example: 900000 },
    discount: { type: "number", example: 0 },
    service_fee: { type: "number", example: 2500 },
    total: { type: "number", example: 902500 },
    expired_at: { type: "string", format: "date-time", nullable: true },
    created_at: { type: "string", format: "date-time" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          quantity: { type: "integer", example: 1 },
          price: { type: "number", example: 900000 },
          subtotal: { type: "number", example: 900000 },
          ticket_type: { type: "object", properties: { id: { type: "string" }, name: { type: "string", example: "VIP" } } },
          event: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              start_at: { type: "string", format: "date-time" },
              banner: { type: "string", nullable: true },
              thumbnail: { type: "string", nullable: true },
              venue: { type: "object", properties: { name: { type: "string" } } },
            },
          },
        },
      },
    },
    payment: {
      type: "object",
      nullable: true,
      description: "Transaksi Midtrans terakhir; null bila order belum pernah berhasil di-charge",
      properties: {
        method: { type: "string", nullable: true, example: "bca_va" },
        status: { type: "string", example: "pending" },
        va_number: { type: "string", nullable: true },
        qr_url: { type: "string", nullable: true },
        deeplink_url: { type: "string", nullable: true },
      },
    },
  },
};

export const orderPaths = {
  "/me/orders": {
    get: {
      tags: ["Orders"],
      security: auth,
      summary: "Riwayat order (transaksi) milik buyer, terbaru dulu",
      description: "Semua status order milik buyer sendiri. Order pending yang punya transaksi bisa dilanjutkan dengan POST /payments/{orderId} (transaksi yang sama dikembalikan).",
      parameters: [
        { name: "page", in: "query", schema: { type: "integer", default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", default: 10, maximum: 100 } },
      ],
      responses: {
        "200": {
          description: "Daftar order (data, total, page, limit, totalPages)",
          content: { "application/json": { schema: { type: "object", properties: { data: { type: "object", properties: { data: { type: "array", items: myOrder } } } } } } },
        },
        "401": { description: "Belum login" },
        "403": { description: "Khusus role buyer" },
      },
    },
  },
} as const;
