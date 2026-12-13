const auth = [{ bearerAuth: [] }];

const ok = (description: string) => ({
  description,
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: {
          success: { type: "boolean" },
          code: { type: "string" },
          status: { type: "integer" },
          message: { type: "string" },
          data: {},
        },
      },
    },
  },
});

export const paymentPaths = {
  "/payments/{orderId}": {
    post: {
      tags: ["Payments"],
      security: auth,
      summary: "Buat transaksi Midtrans Core API dari order pending milik buyer",
      description:
        "Buyer memilih metode bayar; tampilan pembayaran dibuat aplikasi sendiri. gross_amount dihitung server dari total order (dibulatkan ke rupiah). Transaksi kadaluarsa bersamaan dengan order. VA → tampilkan va_number; QRIS → tampilkan gambar qr_url; GoPay → buka deeplink_url (atau tampilkan qr_url). Bila transaksi pending sudah ada, transaksi yang sama dikembalikan (200) walau method berbeda.",
      parameters: [{ name: "orderId", in: "path", required: true, schema: { type: "string", example: "1" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["method"],
              properties: {
                method: { type: "string", enum: ["bca_va", "bni_va", "bri_va", "permata_va", "qris", "gopay"], example: "bca_va" },
              },
            },
          },
        },
      },
      responses: {
        "201": ok("Transaksi dibuat: payment_id, order_number, gross_amount, status, payment_method, va_number, qr_url, deeplink_url, expired_at"),
        "400": ok("method tidak valid"),
        "200": ok("Transaksi pending sudah ada"),
        "401": ok("Belum login"),
        "403": ok("Khusus role buyer"),
        "404": ok("Order tidak ditemukan / bukan milik pengguna"),
        "409": ok("Order bukan pending, sudah kadaluarsa, atau transaksi sedang diproses"),
        "502": ok("Midtrans gagal membuat transaksi"),
        "503": ok("MIDTRANS_SERVER_KEY belum dikonfigurasi"),
      },
    },
  },
  "/payments/{orderId}/sync": {
    post: {
      tags: ["Payments"],
      security: auth,
      summary: "Sinkronkan status pembayaran order milik buyer dari Midtrans",
      description:
        "Tanpa body. Panggil setelah buyer menekan \"Saya sudah bayar\" atau kembali dari aplikasi GoPay. Bila order masih pending dan punya transaksi Midtrans, server menanyakan Status API Midtrans lalu memprosesnya seperti HTTP notification (signature dan gross_amount diverifikasi). Server juga menjalankan sinkronisasi ini tiap menit untuk order pending.",
      parameters: [{ name: "orderId", in: "path", required: true, schema: { type: "string", example: "1" } }],
      responses: {
        "200": ok("Status terbaru: order_number, order_status, payment_status"),
        "401": ok("Belum login"),
        "403": ok("Khusus role buyer"),
        "404": ok("Order tidak ditemukan / bukan milik pengguna"),
        "429": ok("Terlalu banyak request (maks. 30 per menit per IP)"),
        "502": ok("Midtrans gagal dihubungi"),
        "503": ok("MIDTRANS_SERVER_KEY belum dikonfigurasi"),
      },
    },
  },
  "/payments/midtrans/webhook": {
    post: {
      tags: ["Payments"],
      summary: "HTTP notification Midtrans (tanpa JWT, diverifikasi dengan signature_key)",
      description:
        "signature_key = SHA512(order_id + status_code + gross_amount + ServerKey). gross_amount harus sama dengan transaksi tersimpan. settlement/capture(accept) → PAID + e-ticket terbit; pending → tetap PENDING; deny/failure → FAILED + order CANCELLED; cancel → CANCELLED; expire → EXPIRED; refund → REFUNDED. Gagal/kadaluarsa melepas stok dan voucher. Setiap notifikasi terverifikasi disimpan di payment_logs; notifikasi duplikat tidak mengubah status.",
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["order_id", "status_code", "gross_amount", "signature_key", "transaction_status"],
              properties: {
                order_id: { type: "string", example: "ORD-3f1c..." },
                status_code: { type: "string", example: "200" },
                gross_amount: { type: "string", example: "116550.00" },
                signature_key: { type: "string" },
                transaction_status: { type: "string", example: "settlement" },
                fraud_status: { type: "string", example: "accept" },
                transaction_id: { type: "string" },
                payment_type: { type: "string", example: "bank_transfer" },
              },
            },
          },
        },
      },
      responses: {
        "200": ok("Diproses: data.result = applied | unchanged | ignored | late_settlement"),
        "400": ok("Payload tidak valid atau gross_amount tidak cocok"),
        "403": ok("Signature tidak valid"),
        "404": ok("Transaksi tidak ditemukan"),
      },
    },
  },
} as const;
