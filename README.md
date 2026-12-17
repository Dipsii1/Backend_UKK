<div align="center">

# 🎟️ UKK 2026 Backend

**Backend API untuk aplikasi manajemen event dan ticketing UKK 2026**

![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Swagger](https://img.shields.io/badge/Swagger-85EA2D?logo=swagger&logoColor=black)

</div>

---

## 📑 Daftar Isi

- [Prasyarat](#-prasyarat)
- [Instalasi](#-instalasi)
- [Konfigurasi Environment](#-konfigurasi-environment)
- [Menjalankan](#-menjalankan)
- [Deploy Docker](#-deploy-docker)
- [Database](#-database)
- [Arsitektur](#-arsitektur)
- [Dokumentasi API](#-dokumentasi-api)
- [Endpoint](#-endpoint)
- [Format Response](#-format-response)
- [Testing](#-testing)
- [Changelog](#-changelog)

---

## ✅ Prasyarat

- Node.js **22+**
- PostgreSQL (atau [Neon](https://neon.tech) serverless Postgres)

## 📦 Instalasi

```bash
npm install
```

## 🔐 Konfigurasi Environment

Buat file `.env` di root project:

```env
# Database
DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE?sslmode=require"

# JWT
JWT_SECRET="minimal-32-karakter"
JWT_EXPIRES_IN=15m
REFRESH_TOKEN_TTL_DAYS=7
BCRYPT_ROUNDS=12

# Server
NODE_ENV=development
PORT=3000
CLIENT_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3000

# SMTP (verifikasi email & reset kata sandi)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=email@gmail.com
SMTP_PASS=app-password
SMTP_FROM="Tixo <email@gmail.com>"

# Reverse proxy (true hanya jika di belakang proxy/load balancer)
TRUST_PROXY=false

# Midtrans Core API (Sandbox)
MIDTRANS_SERVER_KEY=SB-Mid-server-xxxxxxxx
MIDTRANS_IS_PRODUCTION=false

# Cloudinary (berkas verifikasi organizer & event, disimpan private)
CLOUDINARY_CLOUD_NAME=nama-cloud
CLOUDINARY_API_KEY=123456789012345
CLOUDINARY_API_SECRET=rahasia
```

| Variabel | Keterangan |
|----------|------------|
| `DATABASE_URL` | Connection string PostgreSQL / Neon |
| `JWT_SECRET` | Secret penandatangan JWT (minimal 32 karakter) |
| `JWT_EXPIRES_IN` | Masa berlaku access token |
| `REFRESH_TOKEN_TTL_DAYS` | Masa berlaku refresh token dalam hari |
| `BCRYPT_ROUNDS` | Cost factor bcrypt (4-15) |
| `PORT` | Port server |
| `CLIENT_URL` | Dipakai untuk link email verifikasi & reset kata sandi |
| `CORS_ORIGIN` | Origin frontend yang diizinkan mengirim cookie |
| `SMTP_*` | Konfigurasi pengiriman email (`SMTP_SECURE=true` untuk port 465) |
| `TRUST_PROXY` | Percayai `X-Forwarded-For` dari satu proxy (untuk rate limit per IP) |
| `MIDTRANS_SERVER_KEY` | Server Key Midtrans (Core API + verifikasi `signature_key` webhook). Tanpa ini endpoint pembayaran merespons `503` |
| `MIDTRANS_IS_PRODUCTION` | `false` = Sandbox (`app.sandbox.midtrans.com`), `true` = Production |
| `EXPO_ACCESS_TOKEN` | Opsional. Isi hanya bila *Enhanced Push Security* Expo aktif |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Kredensial Cloudinary untuk berkas verifikasi. Tanpa ini register organizer dan upload berkas event merespons `503` |

## 🚀 Menjalankan

| Perintah | Fungsi |
|----------|--------|
| `npm run dev` | Mode development (tsx watch) |
| `npm run build` | Kompilasi TypeScript ke `dist/` |
| `npm start` | Jalankan hasil build |

## 🐳 Deploy Docker

Image dibangun multi-stage (`Dockerfile`) dan dijalankan lewat Docker Compose. Migration diterapkan otomatis saat container start (`prisma migrate deploy`, idempoten).

| Perintah | Fungsi |
|----------|--------|
| `docker compose up -d --build` | Build image dan jalankan container |
| `docker compose logs -f` | Lihat log container |
| `docker compose down` | Hentikan container |
| `docker compose run --rm api npx prisma migrate status` | Cek status migration dari dalam container |

Catatan:

- Port host mengikuti `PORT` di `.env` (default `5000`): `http://localhost:5000/api/v1` (Swagger: `/api-docs`).
- Container berjalan sebagai `NODE_ENV=production` dan user non-root; health check Docker memakai `GET /api/v1/health` yang mengecek koneksi database.
- Docker membaca nilai `.env` secara harfiah (tanpa pelepasan kutip), jadi **jangan pakai tanda kutip** pada nilai apa pun: `DATABASE_URL=postgresql://...`, bukan `DATABASE_URL="postgresql://..."`.
- Di belakang reverse proxy, set `TRUST_PROXY=true` dan sesuaikan `CORS_ORIGIN`/`CLIENT_URL` dengan alamat publik frontend.

## 🗄️ Database

| Perintah | Fungsi |
|----------|--------|
| `npx prisma migrate dev` | Jalankan migrasi |
| `npx prisma generate` | Generate Prisma Client |
| `npx prisma validate` | Validasi schema |
| `npm run seed` | Isi data contoh (`prisma/seed.ts`) ke database yang sudah kosong |

> Prisma Client di-generate ke `src/generated/prisma`.

**Akun seed** (password semua `12345678`): `admin@ukk.test` (admin); organizer `organizer@ukk.test` (Nusantara Live, verified), `organizer3@ukk.test` (Arunika Creative, verified), `organizer2@ukk.test` (pending), `organizer4@ukk.test` (rejected), `organizer5@ukk.test` (suspended); anggota tim `pm@ukk.test` (project manager), `crew@ukk.test` & `crew2@ukk.test` (front of house, bisa check-in), `security@ukk.test`, `docs@ukk.test`, `finance@ukk.test`; buyer `buyer@ukk.test` s.d. `buyer8@ukk.test`, `unverified@ukk.test` (email belum diverifikasi), `inactive@ukk.test` (nonaktif). Seed hanya untuk database kosong (setelah `migrate reset`), tidak idempotent. Berkas verifikasi diunggah ke Cloudinary (private) saat seed; bila Cloudinary tidak tersedia, berkas dilewati.

## 🏗️ Arsitektur

Setiap domain berada di `src/modules/<domain>/` dan mengikuti pola berlapis:

```mermaid
flowchart LR
    A[Route] --> B[Controller] --> C[Service] --> D[Repository] --> E[Prisma] --> F[(PostgreSQL)]
```

| Layer | Tanggung jawab |
|-------|----------------|
| **Route** | Definisi endpoint + middleware (auth, role, validasi) |
| **Controller** | Parsing HTTP, memanggil service, mengirim response |
| **Service** | Aturan bisnis (hash password, JWT, token, validasi domain) |
| **Repository** | Interaksi database via Prisma |
| **Prisma** | ORM yang menghasilkan client di `src/generated/prisma` |

Domain saat ini: `auth`, `user`, `event`, `organizer`, dan `admin`. Konfigurasi, middleware, utilitas, serta Prisma adalah shared infrastructure di luar folder module.

## 📚 Dokumentasi API

Swagger UI tersedia di:

```
http://localhost:3000/api-docs
```

Dokumentasi dipecah per section (Auth, Users, Events) di `src/config/swagger/`.
Dokumentasi produk, standar engineering, keamanan, testing, serta runbook tersedia di [`src/docs/`](src/docs/index.md).
Postman Collection seluruh endpoint tersedia di [`postman/UKK_2026.postman_collection.json`](postman/UKK_2026.postman_collection.json) dan dapat langsung diimpor ke Postman.

> Base path semua endpoint: **`/api/v1`**

## 🔌 Endpoint

### Health

| Method | Path | Akses | Keterangan |
|:------:|------|:-----:|------------|
| `GET` | `/api/v1/health` | Publik | Status layanan, uptime, dan koneksi database (`200` normal, `503` bila database tidak terjangkau) |

### Auth

| Method | Path | Keterangan |
|:------:|------|------------|
| `POST` | `/api/v1/auth/register` | Registrasi akun baru (role `buyer`) |
| `POST` | `/api/v1/auth/register-organizer` | Registrasi organizer website (`multipart/form-data`, role `organizer`, status awal `pending`) + 4 berkas legalitas wajib (lihat [Berkas Verifikasi](#berkas-verifikasi)) |
| `POST` | `/api/v1/auth/login` | Login (`refresh_token` dikirim sebagai cookie) |
| `POST` | `/api/v1/auth/refresh-token` | Refresh access token |
| `POST` | `/api/v1/auth/logout` | Logout (butuh token) |
| `GET` | `/api/v1/auth/me` | Profil pengguna (butuh token) |
| `POST` | `/api/v1/auth/reset-password/request` | Request link reset kata sandi (email) |
| `POST` | `/api/v1/auth/reset-password/confirm` | Konfirmasi reset kata sandi |
| `GET` | `/api/v1/auth/reset-password` | Halaman HTML form reset kata sandi |
| `POST` | `/api/v1/auth/verify-email/request` | Request ulang link verifikasi email |
| `POST` | `/api/v1/auth/verify-email/confirm` | Konfirmasi verifikasi email via API |
| `GET` | `/api/v1/auth/verify-email` | Halaman HTML verifikasi email |

### User

| Method | Path | Akses | Keterangan |
|:------:|------|:-----:|------------|
| `GET` | `/api/v1/users` | 🔒 admin | Daftar pengguna (pagination `page`, `limit`) |
| `GET` | `/api/v1/users/:id` | 👤 pemilik / admin | Detail pengguna by ID |
| `PUT` | `/api/v1/users/:id` | 👤 pemilik / admin | Update email (wajib verifikasi ulang) / role (hanya admin, diaudit) |
| `DELETE` | `/api/v1/users/:id` | 🔒 admin | Nonaktifkan pengguna (soft delete, sesi dicabut, diaudit) |
| `PATCH` | `/api/v1/users/:id/profile` | 👤 pemilik / admin | Update profil (`full_name`) |

### Event

| Method | Path | Akses | Keterangan |
|:------:|------|:-----:|------------|
| `GET` | `/api/v1/events` | Publik | Daftar event dengan pagination & filter (lokasi, tanggal, kategori, harga) |
| `GET` | `/api/v1/events/filters` | Publik | Daftar kota dan kategori yang memiliki event mendatang |
| `GET` | `/api/v1/events/:id` | Publik | Detail event & daftar jenis tiket (kecuali `inactive`) |

### Organizer

Semua endpoint berikut memerlukan JWT dengan role `organizer`; akses data juga dibatasi ke organizer pemilik festival. Operasi tulis (buat/ubah/hapus/ajukan) hanya untuk organizer berstatus `verified`.

Alur status festival: `draft` → (`submit`, berkas verifikasi opsional) → `pending_review` → (admin approve) → `published`, atau (admin reject + alasan) → `rejected`. Festival hanya bisa diubah atau dihapus saat berstatus `draft`/`rejected`; setelah diajukan, tiket hanya boleh diubah kuota/statusnya (harga terkunci). Tiket bisa ditambah saat `draft`/`rejected`, dan juga saat `published` (selama festival belum berakhir) untuk membuka **gelombang** baru.

**Gelombang tiket:** setiap tipe tiket punya field `wave` (default `1`) dan jadwal jual sendiri `sale_start_at`/`sale_end_at`. Gelombang berikutnya otomatis terbuka saat **semua** tipe tiket gelombang sebelumnya di festival yang sama habis (`sold >= quota`), nonaktif, atau jadwal jualnya lewat — dan tetap harus berada dalam jadwal jualnya sendiri. Sebelum itu, `PUT` item cart ke gelombang tersebut ditolak `409`. Contoh: `{ "event_id": "1", "name": "Reguler", "wave": 2, "price": 150000, "quota": 200, "sale_start_at": "2026-12-01T00:00:00Z" }`. Daftar tiket diurutkan per gelombang.

| Method | Path | Keterangan |
|:------:|------|------------|
| `GET`, `POST` | `/api/v1/organizer/event` | Daftar (pagination) dan buat festival |
| `GET`, `PATCH`, `DELETE` | `/api/v1/organizer/event/:id` | CRUD festival; festival bertiket terjual atau memiliki order tidak dapat dihapus |
| `POST` | `/api/v1/organizer/event/:id/submit` | Ajukan festival `draft`/`rejected` (minimal satu tipe tiket; berkas verifikasi opsional) untuk direview admin |
| `GET` | `/api/v1/organizer/event/:id/documents` | Daftar berkas verifikasi festival (signed URL 10 menit) |
| `PUT` | `/api/v1/organizer/event/:id/documents/:type` | Unggah/ganti satu berkas verifikasi (field `file`) saat festival `draft`/`rejected` |
| `GET` | `/api/v1/organizer/event/:id/tickets` | Daftar tiket pada festival |
| `GET` | `/api/v1/organizer/event/:id/sales` | Monitoring order paid, tiket terjual, pendapatan, dan kuota per tipe tiket |
| `GET` | `/api/v1/organizer/dashboard/charts` | Data chart dashboard event milik sendiri (lihat [Chart Dashboard](#chart-dashboard)); filter opsional `event_id` |
| `POST` | `/api/v1/organizer/tickets` | Buat tipe tiket, kuota, dan gelombang (`wave`); bisa saat festival `published` |
| `GET`, `PATCH`, `DELETE` | `/api/v1/organizer/tickets/:id` | CRUD tiket dan manajemen kuota; kuota tidak boleh kurang dari penjualan |

### Cart

Semua endpoint cart memerlukan JWT dengan role `buyer`. Item keranjang menahan kuota tiket selama 15 menit. `max_purchase` dihitung dari keranjang ditambah order `pending`/`paid` milik user.

| Method | Path | Keterangan |
|:------:|------|------------|
| `GET` | `/api/v1/cart` | Keranjang aktif beserta masa berlaku reservasi per item |
| `PUT` | `/api/v1/cart/items` | Tambah atau ubah jumlah item; body: `ticket_type_id`, `quantity` |
| `DELETE` | `/api/v1/cart/items/:ticketTypeId` | Hapus item dan lepaskan reservasi tiket |
| `POST` | `/api/v1/cart/checkout` | Buat order pending dan kalkulasi voucher, admin fee, pajak, serta total |

### Payments

| Method | Endpoint | Keterangan |
|--------|----------|------------|
| `POST` | `/api/v1/payments/:orderId` | (buyer, pemilik order) Buat transaksi Midtrans Core API dari order `pending`. Body `{ "method": "bca_va" \| "bni_va" \| "bri_va" \| "permata_va" \| "qris" \| "gopay" }`; `gross_amount` dihitung server dari total order. Mengembalikan `payment_method`, `va_number` (VA), `qr_url` (QRIS/GoPay), `deeplink_url` (GoPay), dan `expired_at` untuk ditampilkan aplikasi sendiri. Bila transaksi pending sudah ada, transaksi yang sama dikembalikan (`200`) walau `method` berbeda |
| `POST` | `/api/v1/payments/:orderId/sync` | (buyer, pemilik order) Tanyakan status order `pending` ke Status API Midtrans lalu proses seperti notifikasi (signature + `gross_amount` diverifikasi). Panggil setelah buyer menekan "Saya sudah bayar" atau kembali dari aplikasi GoPay. Mengembalikan `order_status` dan `payment_status` |
| `POST` | `/api/v1/payments/midtrans/webhook` | (publik, dipanggil Midtrans) HTTP notification. Diverifikasi dengan `signature_key` = SHA512(`order_id`+`status_code`+`gross_amount`+ServerKey) dan `gross_amount` harus sama dengan transaksi tersimpan |

Atur **Payment Notification URL** di Dashboard Midtrans Sandbox ke `https://<host>/api/v1/payments/midtrans/webhook`. Di sandbox, pembayaran VA/QRIS/GoPay disimulasikan lewat `https://simulator.sandbox.midtrans.com`. Saat server lokal (Midtrans tidak bisa memanggil localhost), status tetap tersinkron lewat `POST /payments/:orderId/sync` dan job tiap menit.

Pemetaan status: `settlement` / `capture` (fraud `accept`) → payment `settlement`, order `paid`, e-ticket terbit; `pending` → tetap pending; `deny`/`failure` → payment `failed`, order `cancelled`; `cancel` → payment `cancelled`, order `cancelled`; `expire` → `expired`; `refund` → `refunded` (tiket `issued` dibatalkan). Order batal/kadaluarsa melepas stok dan voucher. Settlement yang datang setelah order kadaluarsa tidak menerbitkan tiket dan dicatat di audit log (`needs_refund`).

### E-Ticket (Buyer)

Memerlukan JWT role `buyer`. Hanya tiket milik sendiri dari order `paid` yang dikembalikan; tiket buyer lain atau order belum dibayar → `404`.

| Method | Endpoint | Keterangan |
|--------|----------|------------|
| `GET` | `/api/v1/me/tickets?page=&limit=` | Daftar e-ticket: event (judul, venue, `gate_open_at`, `start_at`, `end_at`), ticket type, `ticket_code`, status `UNUSED`/`USED`/`CANCELLED`/`EXPIRED`, dan `qr_code` (PNG data URL) |
| `GET` | `/api/v1/me/tickets/:ticketId` | Detail satu e-ticket dengan field yang sama |

E-ticket diterbitkan otomatis saat pembayaran terverifikasi: satu record per unit tiket, dengan `ticket_code` dan `qr_token` acak yang unik. QR hanya berisi `qr_token` (tanpa data pribadi/pembayaran) dan dirender saat diminta, tidak disimpan sebagai file.

### Check-in

| Method | Endpoint | Keterangan |
|--------|----------|------------|
| `POST` | `/api/v1/check-in` | (organizer pemilik event yang `verified`, atau admin) body `event_id`, `qr_token`. Sukses → status tiket `USED`, menyimpan `checked_in_at` dan `checked_in_by` |

Jendela check-in dimulai dari `gate_open_at` (atau `start_at` bila kosong) sampai `end_at` event. Validasi gagal tidak mengubah status tiket. Setiap scan dicatat di `ticket_scans` beserta petugas, waktu, event, dan hasilnya.

| HTTP | `code` | Kondisi |
|------|--------|---------|
| `400` | `VALIDATION_ERROR` | Body tidak valid atau format QR salah |
| `403` | `CHECKIN_FORBIDDEN` | Bukan organizer pemilik event, atau organizer belum `verified` |
| `404` | `EVENT_NOT_FOUND` | Event tidak ditemukan |
| `404` | `TICKET_NOT_FOUND` | Token QR tidak dikenal |
| `409` | `WRONG_EVENT` | Tiket untuk event lain |
| `409` | `CHECKIN_NOT_OPEN` / `CHECKIN_CLOSED` | Di luar jendela check-in |
| `409` | `TICKET_UNPAID` | Order belum dibayar |
| `409` | `TICKET_CANCELLED` / `TICKET_EXPIRED` | Tiket dibatalkan atau kadaluarsa |
| `409` | `TICKET_USED` | Tiket sudah dipakai |

### Admin

Semua endpoint berikut memerlukan JWT dengan role `admin`. Perubahan status dan approval dicatat pada `audit_logs`.

| Method | Path | Keterangan |
|:------:|------|------------|
| `GET` | `/api/v1/admin/events` | Daftar event semua organizer untuk review (`status`, `search`, paginasi) beserta organizer, venue, dan jumlah berkas/kelas tiket |
| `GET` | `/api/v1/admin/event/:id/documents` | Berkas verifikasi event (signed URL 10 menit) untuk direview sebelum approve |
| `PUT` | `/api/v1/admin/event/:id/approve` | Menyetujui event `pending_review` milik organizer `verified` dan mempublikasikannya (berkas event opsional, tetap bisa direview admin) |
| `PUT` | `/api/v1/admin/event/:id/reject` | Menolak event `pending_review` dengan `reason` (10–1000 karakter); status menjadi `rejected` dan organizer bisa memperbaiki lalu mengajukan ulang |
| `GET` | `/api/v1/admin/users` | Daftar pengguna dengan pagination serta filter `search`, `role`, dan `is_active` |
| `PATCH` | `/api/v1/admin/users/:id/status` | Mengaktifkan/menonaktifkan akun melalui body `{ "is_active": boolean }` |
| `GET` | `/api/v1/admin/organizers` | Daftar organizer dengan pagination dan filter status |
| `GET` | `/api/v1/admin/organizers/:id/documents` | Berkas legalitas organizer (signed URL 10 menit) |
| `PATCH` | `/api/v1/admin/organizers/:id/status` | Memperbarui status organizer (`pending`, `verified`, `rejected`, `suspended`); `verified` ditolak `409` bila berkas legalitas belum lengkap |
| `GET` | `/api/v1/admin/dashboard` | Ringkasan user, organizer, event, pending approval, order paid, pendapatan, dan order terbaru |
| `GET` | `/api/v1/admin/transaction-logs` | Log order/pembayaran dengan pagination dan filter status/rentang tanggal |
| `GET` | `/api/v1/admin/dashboard/charts` | Data chart dashboard seluruh sistem (lihat [Chart Dashboard](#chart-dashboard)) |

### Berkas Verifikasi

Untuk mencegah event fiktif, organizer dan event wajib melampirkan berkas (PDF/JPG/PNG, maks 5 MB). Tipe file dicek dari isi file (magic bytes), bukan dari ekstensi. Berkas disimpan sebagai file **private** di Cloudinary dan hanya bisa diakses lewat signed URL berumur 10 menit, yang diberikan ke admin (berkas organizer dan event) dan organizer pemilik (berkas event). Response tidak pernah memuat `storage_key`.

| Tahap | Field / `type` | Berkas |
|-------|----------------|--------|
| Register organizer | `business_entity` | Akta pendirian PT/CV |
| | `nib` | Nomor Induk Berusaha |
| | `npwp` | NPWP badan |
| | `pic_ktp` | KTP penanggung jawab |
| Sebelum submit event | `cooperation_agreement` | Perjanjian Kerja Sama (PKS) bermeterai: harga tiket, fee, jadwal pencairan, mekanisme refund |
| | `venue_permit` | Izin penggunaan venue dari pengelola |
| | `crowd_permit` | Izin keramaian kepolisian (atau surat pengajuan izin + perjanjian sewa venue bila izin belum terbit) |
| | `artist_confirmation` | Kontrak / surat konfirmasi artis atau line-up |
| | `liability_statement` | Surat Pernyataan Tanggung Jawab Mutlak (SPTJM) |

Admin hanya bisa memberi status organizer `verified` bila keempat berkas legalitas ada, Berkas event (lima jenis) opsional untuk sementara: event tetap bisa diajukan dan di-approve walau berkas belum lengkap.

### Chart Dashboard

`GET /admin/dashboard/charts` dan `GET /organizer/dashboard/charts` memakai kontrak yang sama:

- **Query:** `start_date`, `end_date` (`YYYY-MM-DD`, WIB, inklusif; default 30 hari terakhir, maksimal 366 hari), `interval` = `day` | `week` (mulai Senin) | `month`. Organizer dapat menambah `event_id`.
- **`meta`:** rentang, interval, `timezone: "Asia/Jakarta"`, `currency: "IDR"`, `previous_period`, `generated_at`.
- **`summary`:** KPI `gross_sales`, `tickets_sold`, `paid_orders` berbentuk `{ value, previous, change_pct }` (dibanding periode sebelumnya dengan panjang sama; `change_pct` `null` bila sebelumnya 0).
- **`charts`:** setiap chart berformat `{ type: "line"|"bar"|"donut", labels: [], series: [{ key, name, unit: "IDR"|"count", data: [] }] }` — langsung dipetakan ke Chart.js/ApexCharts/Recharts. Time series selalu lengkap per bucket (0 bila kosong); label donut memuat semua status enum.
  - Admin: `sales_trend`, `order_status`, `top_events` (top 5), `user_growth` (buyer/organizer baru), `event_status`.
  - Organizer: `sales_trend`, `order_status`, `top_events`, `ticket_type_sales` (terjual vs tersisa, top 10), `check_in` (status e-ticket), `event_status`. Tiga terakhir adalah snapshot terkini.
- Penjualan = item order `paid` berdasarkan waktu settlement (sebelum diskon/biaya). Response di-cache browser `Cache-Control: private, max-age=60`.

### Notifikasi, Push & Realtime

Push notification memakai **Expo Push Service**; realtime memakai **Socket.IO** di port/server yang sama dengan API.

| Method | Path | Keterangan |
|:------:|------|------------|
| `GET` | `/api/v1/notifications` | Notifikasi milik user login (pagination) + jumlah `unread` |
| `PATCH` | `/api/v1/notifications/:id/read` | Tandai notifikasi sendiri sudah dibaca |
| `POST` | `/api/v1/notifications/push-tokens` | Daftarkan Expo push token perangkat `{ "token": "ExponentPushToken[...]" }` (panggil setelah login) |
| `DELETE` | `/api/v1/notifications/push-tokens` | Hapus token perangkat (panggil saat logout) |
| `POST` | `/api/v1/notifications/broadcast` | **Admin**: kirim `{ title, message?, type?, role: "buyer" \| "organizer" \| "all" }` ke semua user aktif role tersebut. Disimpan ke `notifications`, dikirim via websocket + Expo push, dicatat di `audit_logs`. Response `{ recipients, push_sent }` |

Koneksi websocket dari aplikasi mobile (`socket.io-client`):

```ts
const socket = io("https://api.example.com", { auth: { token: accessToken } });
socket.on("notification:new", (n) => { /* tampilkan / refetch notifikasi */ });
socket.on("order:updated", (o) => { /* { order_number, order_status, payment_status } → refetch order & e-ticket */ });
socket.on("event:published", (e) => { /* { id, public_id, title } → refresh daftar event */ });
socket.on("connect_error", () => { /* token invalid/expired: refresh token lalu socket.connect() */ });
```

| Event | Penerima | Pemicu |
|-------|----------|--------|
| `notification:new` | User dengan role target (atau semua) | Broadcast admin |
| `order:updated` | Pemilik order saja | Webhook Midtrans mengubah status pembayaran/order |
| `event:published` | Semua client terhubung | Admin approve event |

Token push yang dilaporkan Expo sebagai `DeviceNotRegistered` otomatis dihapus. Gagal push tidak membatalkan notifikasi yang sudah tersimpan.

## 📨 Format Response

**Sukses**

```json
{
  "success": true,
  "code": "OK",
  "status": 200,
  "message": "Success",
  "data": {}
}
```

**Error**

```json
{
  "success": false,
  "code": "UNAUTHORIZED",
  "status": 401,
  "message": "Email Atau Password Salah"
}
```

## 🧪 Testing

```bash
npm test
npm run test:watch
npm run test:coverage
```

Testing memakai Vitest, Supertest, dan `vitest-mock-extended`. Unit test memock Prisma; test HTTP memock singleton Prisma sehingga tidak membutuhkan database atau layanan eksternal. Helper `tests/helpers/prisma.mock.ts` tersedia untuk test repository/unit yang membutuhkan Prisma mock dengan reset otomatis.

`npm run test:coverage` mengukur `src/modules/**/*.{controller,service}.ts` dengan threshold minimal 80% untuk lines, functions, statements, dan branches. Controller diuji lewat route asli (`tests/controllers.test.ts`) dengan service di-mock; aturan bisnis service di `tests/service-rules.test.ts`.

## 📝 Changelog

### 2026-12-18 — Sembunyikan acara yang sudah dimulai
- `GET /api/v1/events?upcoming=true` dan `GET /api/v1/events/filters` kini memakai `start_at` (waktu mulai acara), bukan `end_at`: event hilang dari daftar begitu jam mulainya lewat, termasuk acara yang sedang berlangsung.
- Filter `?upcoming=` dipasang lewat `AND` agar tidak saling menimpa dengan `?date=` pada field `start_at`.

### 2026-12-18 — Deploy Docker
- Tambah `Dockerfile` multi-stage (build TypeScript + Prisma Client, runtime Alpine non-root) dan `docker-compose.yml`; migration diterapkan otomatis saat container start via `prisma migrate deploy`.
- Tambah `.dockerignore` agar `.env`, `node_modules`, `dist`, dan hasil generate tidak masuk build context.
- Prisma Client hasil generate (`src/generated/prisma`) disalin ke `dist/generated/prisma` saat build karena runtime dijalankan dari `dist/`.
- Catatan konfigurasi: nilai `.env` tidak boleh berkutip karena Docker membacanya harfiah; `DATABASE_URL` dan `SMTP_FROM` tidak lagi dikutip.

### 2026-12-17 — Filter event mendatang
- Tambah `GET /api/v1/events/filters` untuk mengambil kategori dan kota berdasarkan event published yang belum selesai.
- `GET /api/v1/events?upcoming=true` membatasi hasil event ke yang belum selesai agar filter kota/kategori di mobile tidak terpotong oleh pagination.

### 2026-12-17 — Notifikasi status pesanan
- Checkout kini menyimpan notifikasi pesanan baru dalam transaksi pembuatan order. Pelepasan order yang kedaluwarsa secara lokal juga menyimpan notifikasi dalam transaksi yang sama.
- Perubahan pembayaran menjadi berhasil, kedaluwarsa, dibatalkan, atau dikembalikan menyimpan notifikasi buyer dalam transaksi yang sama dengan perubahan status pesanan.
- Notifikasi membawa referensi order; realtime dan Expo push mengirim referensi tersebut agar aplikasi membuka detail pesanan saat notifikasi ditekan.

### 2026-12-17 — Verifikasi email melalui aplikasi
- Email verifikasi menyediakan tautan `tixo://verify-email?token=...` untuk membuka aplikasi mobile; tautan web tetap tersedia sebagai fallback.

### 2026-12-17 — Sinkronisasi pembayaran setelah order kedaluwarsa
- Job dan endpoint sinkronisasi tetap mengecek transaksi Midtrans berstatus `pending` meski order sudah `expired`, agar status akhir pembayaran tetap terdeteksi.

### 2026-12-13 — Pembayaran Midtrans Core API (tanpa halaman Snap)
- `POST /api/v1/payments/:orderId` kini memakai Core API `/v2/charge` dan wajib body `method` (`bca_va`, `bni_va`, `bri_va`, `permata_va`, `qris`, `gopay`). Response berisi `va_number`, `qr_url`, dan `deeplink_url` sehingga aplikasi menampilkan instruksi bayar sendiri tanpa diarahkan ke halaman Midtrans. Expiry transaksi tetap disamakan dengan `expired_at` order lewat `custom_expiry`.
- Transaksi dianggap sudah dibuat di Midtrans bila `provider_transaction_id` terisi (dipakai sync, job tiap menit, dan masa tenggang pelepasan order).
- Migrasi `20261213100000_payment_core_api`: hapus kolom `snap_token` dan `redirect_url`, tambah `va_number`, `qr_url`, `deeplink_url` pada `payments`.

### 2026-12-12 — Perbaikan hasil audit: hapus item keranjang & batas sync
- `DELETE /cart/items/:ticketTypeId` kini berjalan dalam transaksi `Serializable` dan hanya menghapus hold kursi yang masih milik keranjang, sehingga checkout paralel tidak bisa kehilangan kursinya.
- `POST /payments/:orderId/sync` dibatasi 30 request per menit per IP karena tiap panggilan memakai Server Key ke Status API Midtrans.

### 2026-12-12 — Perbaikan hasil audit: hold kursi & job sinkron
- `POST /seat-maps/:id/reservations` kini memakai aturan kuota dan gelombang yang sama dengan `PUT /cart/items`: ditolak `409` bila `sold` + hold aktif semua keranjang + kursi baru melebihi `quota`, atau gelombang sebelumnya masih dijual. Lock `ticket_types` diambil sebelum lock kursi agar urutan lock sama dengan cart dan pembayaran.
- Job sinkron Midtrans tidak memproses status yang masih `pending` (tidak ada lock `ticket_types` maupun baris `payment_logs` tiap menit).
- Putaran job sinkron tidak lagi bertumpuk saat Midtrans lambat; pelepasan order/hold kursi berjalan tanpa menunggu sinkron.

### 2026-12-12 — Sinkronisasi status pembayaran Midtrans
- Endpoint baru `POST /api/v1/payments/:orderId/sync` (buyer): bila order masih `pending` dan punya transaksi Snap, server memanggil Status API Midtrans lalu memprosesnya lewat jalur notifikasi yang sama (signature dan `gross_amount` tetap diverifikasi).
- Job tiap menit kini menyinkronkan hingga 50 order `pending` bertransaksi Snap (paling dekat kadaluarsa dulu) sebelum melepas order kadaluarsa.
- Order yang punya transaksi Snap baru dilepas 5 menit setelah `expired_at`, agar pembayaran menjelang kadaluarsa sempat tercatat. Penyebab: HTTP notification tidak sampai ke server lokal, sehingga order yang sudah dibayar tetap `pending` dan kursi tetap `held`.

### 2026-12-12 — Perbaikan hasil audit (kursi, rate limit, voucher)
- Hold kursi kadaluarsa kini ikut mengurangi jumlah di keranjang dan `ticket_locks`, sehingga pembeli tidak lagi membayar tiket kursi lebih banyak dari kursi yang dipilih.
- `POST /seat-maps/:id/reservations` menolak event yang tidak sedang dijual (`409`) dan hold yang melebihi `max_purchase` (order pending/paid + kursi yang masih ditahan).
- Rate limit global naik ke 1500 request/15 menit per IP; `/api/v1/check-in` dan webhook Midtrans tidak ikut limit per IP.
- Kode voucher di checkout tidak lagi peka huruf besar/kecil.
- Viewport denah publik kini memfilter batas kiri/atas juga.
- Bersih-bersih: hapus cek mock di `PaymentService`, `?? []` pada hasil `findMany`, dan hapus kunci kadaluarsa di `GET /cart`.
- Test baru `tests/seat-map-repository.test.ts`.

### 2026-12-11 — Seeder event musisi Indonesia & lari
- Event seed diganti menjadi 12 event: konser Hindia, Reality Club, Nadin Amizah, Tulus, Sheila on 7, Bernadya, Barasuara (published), Dewa 19 (pending review), Kunto Aji (draft), serta Jakarta Night Run, Merdeka Fun Run, dan Surabaya Fun Run (sedang berlangsung, penjualan dibuka sampai event selesai).
- Banner, poster, dan galeri memakai foto berlisensi bebas dari Wikimedia Commons (kredit lisensi di `alt_text` galeri). Seed mengunduh tiap foto sekali lalu mengunggahnya ke Cloudinary publik (`ukk-2026/seed/*`, overwrite saat seed ulang); bila gagal, URL Wikimedia asli dipakai.
- Seed tidak lagi membuat order, pembayaran, e-ticket, check-in, cart, atau reservasi kursi; ticket type, seat map Hindia, dan voucher (`UKK2026`, `HEMAT50K`, `HINDIA20`, `RCVIP`, `LARI25`) tetap ada agar alur beli bisa dicoba.

### 2026-12-10 — Seeder lengkap
- `prisma/seed.ts` ditulis ulang mengikuti schema terbaru: 15 event (10 published termasuk 1 sedang berlangsung, pending review, draft, rejected, completed, cancelled) dengan banner, thumbnail, poster, galeri, sponsor (gambar picsum), detail, jadwal, tag, dan check-in device.
- Mencakup 5 organizer (verified/pending/rejected/suspended) + berkas legalitas, anggota tim dengan jabatan kru, berkas event (termasuk `seat_map`), seat map Festival & Jazz (shapes, section `curve`/rotasi), gelombang tiket (early bird Jazz sold out → gelombang 2 terbuka), voucher platform/event/kelas tiket, order paid tersebar 60 hari untuk chart + pending/expired/cancelled/refunded, e-ticket, check-in & scan log (success/duplicate/invalid), cart aktif dengan ticket lock & reservasi kursi, notifikasi, push token, banner, audit & activity log.
- `sold` setiap ticket type = unit order `pending` + `paid`; status kursi sinkron dengan order/cart.

### 2026-11-25 — Berkas verifikasi organizer & event
- `POST /auth/register-organizer` kini `multipart/form-data` dan wajib melampirkan akta PT/CV, NIB, NPWP, serta KTP penanggung jawab. Berkas diunggah setelah cek duplikat email/slug; bila penulisan database gagal, file yang sudah terunggah dihapus kembali. **Breaking:** client lama yang mengirim JSON kini mendapat `400`.
- Endpoint baru `GET /organizer/event/:id/documents` dan `PUT /organizer/event/:id/documents/:type` untuk PKS, izin venue, izin keramaian, konfirmasi artis, dan SPTJM (hanya saat `draft`/`rejected`; file lama dihapus saat diganti). Submit event ditolak `409` sampai kelima berkas ada.
- Admin: `GET /admin/organizers/:id/documents` dan `GET /admin/event/:id/documents` (signed URL 10 menit). Status organizer `verified` dan approve event ditolak `409` bila berkas belum lengkap.
- Tabel `organizer_documents` dan `event_documents` (unik per pemilik + jenis) lewat migrasi `20261125021338_add_verification_documents`. Migrasi ini juga menyelaraskan FK tabel seat map dengan schema dan memindah default `seats.public_id` ke Prisma Client (drift dari migrasi seat map yang ditulis manual).
- Util `src/utils/document-storage.ts` (Cloudinary, tipe `private`) dan middleware `src/middlewares/upload.middleware.ts` (multer memory storage, maks 5 MB, validasi magic bytes PDF/JPG/PNG). Dependency baru `cloudinary`, `multer`; env baru `CLOUDINARY_*`. Swagger dan Postman diperbarui.
- Catatan seed: organizer dan event hasil seed tidak memiliki berkas, sehingga `organizer2@ukk.test` tidak bisa diverifikasi sebelum berkas legalitasnya diunggah. Event `pending_review` hasil seed tetap bisa di-approve karena berkas event opsional.

### 2026-11-24 — Chart dashboard admin & organizer
- Modul baru `src/modules/analytics/` dengan endpoint `GET /api/v1/admin/dashboard/charts` dan `GET /api/v1/organizer/dashboard/charts`.
- Kontrak chart seragam (`type`/`labels`/`series`), bucket WIB zero-fill (`day`/`week`/`month`), KPI dengan perbandingan periode sebelumnya, validasi rentang maks 366 hari, scoping organizer per event milik sendiri, `Cache-Control: private, max-age=60`, Swagger di `src/config/swagger/analytics.paths.ts`, test di `tests/analytics.test.ts`.

### 2026-11-24 — Database seeder
- `prisma/seed.ts` mengisi semua tabel: master data, user + profil (password `12345678`), organizer, kategori/tag/venue, event (published, berlangsung, pending review, draft, completed) beserta detailnya, ticket type bergelombang, seat map VIP, voucher, order paid/pending/expired + pembayaran, e-ticket (termasuk yang sudah check-in + scan log), cart aktif dengan ticket lock & reservasi kursi, notifikasi, push token, banner, audit & activity log.
- Dijalankan via `npm run seed` (`migrations.seed` di `prisma.config.ts`).

### 2026-11-23 — Konsistensi modul seat map
- Menyelaraskan struktur modul `seat-map` dengan modul lain: tipe input dipindah ke `seat-map.types.ts`, controller memisahkan parsing parameter, route dikelompokkan menjadi viewer publik, organizer, serta buyer, dan seluruh query/transaksi `SeatMapRepository`, schema validation, serta Swagger ditulis multiline dengan gaya yang seragam. Tidak ada perubahan kontrak API atau perilaku.

### 2026-11-23 — Seat map & reservasi kursi
- Menambahkan denah kursi terstruktur (`seat_maps`, `seat_sections`, `seats`, dan `seat_reservations`) melalui migrasi `20261123093000_add_seat_maps`. Frontend menerima primitive geometri, sehingga React-Konva dapat mengedit dan SVG dapat menampilkan denah tanpa menyimpan SVG markup di database.
- Organizer dapat mengambil dan menyimpan denah pada `GET`/`PUT /api/v1/organizer/event/:id/seat-map` saat event masih `draft`/`rejected`. Viewer publik menggunakan `GET /api/v1/events/:id/seat-map`; parameter viewport `x`, `y`, `width`, `height` membatasi kursi yang dikirim untuk culling.
- Buyer menahan kursi lewat `POST /api/v1/seat-maps/:id/reservations`. Hold berlaku **5 menit**, atomik dengan transaksi PostgreSQL Serializable dan row lock, menambah tipe tiket terkait ke cart, dan otomatis dilepas oleh job satu-menit.
- Checkout memindahkan reservasi kursi ke order; settlement Midtrans menandai kursi `sold` dan mengaitkannya ke e-ticket. Perubahan status memancarkan event Socket.IO `seat:status-changed` berisi delta status saja.

### 2026-11-26 — Perbaikan hasil audit
- Halaman `GET /auth/reset-password` kini menolak parameter `token` ganda (`?token=a&token=b`) dengan `400`, sebelumnya crash `500`.
- Peta error lama berbasis `error.message` (`EMAIL_EXISTS`, dll.) di error handler dihapus karena tidak lagi dipakai; semua error domain memakai `AppError`.
- Tiga salinan konversi Decimal → number disatukan menjadi `toNumber` di `src/utils/currency.ts`.
- Test repository cart (`tests/cart-repository.test.ts`) untuk penjaga anti-oversell: kuota memperhitungkan reservasi cart lain, kursi terakhir tepat di kuota, checkout menaikkan `sold` dan mengosongkan cart, serta menolak bila stok sudah diambil atau reservasi kadaluarsa.
- Pengiriman email verifikasi di `AuthService` disatukan (`issueVerification`/`mailVerification`) dari tiga salinan.
- Konfigurasi coverage kini menunjuk ke `src/modules/**/*.{controller,service}.ts` (sebelumnya folder lama yang sudah tidak ada, sehingga coverage selalu 0/0). Ditambah test controller via HTTP dan test aturan bisnis organizer/admin/cart/notification; coverage kini ~96% statements, ~92% branches.
- Filter `?date=YYYY-MM-DD` di daftar event publik kini dibaca sebagai hari kalender WIB (UTC+7). Sebelumnya UTC, sehingga event antara 00:00–06:59 WIB muncul di tanggal sebelumnya.
- Saat email user diganti (`PUT /users/:id`), email verifikasi otomatis dikirim ke alamat baru. Status `email_verified` direset dan refresh token dicabut, sehingga user harus memverifikasi alamat baru sebelum bisa memakai API lagi.
- Error 500 tak terduga kini selalu dicatat ke log, termasuk di production. Stack trace tetap hanya dikirim ke client saat development.
- Job tiap 1 menit (di proses server) melepas stok order `pending` yang lewat `expired_at`, sehingga tiket yang tidak dibayar kembali tersedia walau tidak ada aktivitas cart. Memakai transaksi Serializable dan guard status yang sama dengan cart, jadi stok tidak dilepas dua kali.

### 2026-11-26 — Push notification & realtime websocket
- Postman collection: folder baru `Cart (Buyer)` (lihat, atur item/reservasi, hapus item, checkout); `baseUrl` dibetulkan ke port default server `5000`.
- Postman collection: folder baru `Notifications` (daftar, tandai baca, daftar/hapus Expo push token, broadcast admin) dan variabel `notificationId`, `pushToken`.
- Module baru `notification`: daftar & tandai baca notifikasi, registrasi Expo push token, dan broadcast admin per role (`buyer`/`organizer`/`all`).
- Tabel baru `push_tokens` (migrasi `20261126090000_add_push_tokens`); token unik per perangkat, pindah ke user baru bila perangkat ganti akun.
- Socket.IO (`src/lib/socket.ts`) dengan autentikasi access token saat handshake; room per user dan per role. Event: `notification:new`, `order:updated`, `event:published`.
- Helper `src/utils/expo-push.ts` (batch 100, hapus token `DeviceNotRegistered`). Env opsional `EXPO_ACCESS_TOKEN`.
- `verifyAccessToken` diekstrak dari middleware `authenticate` agar dipakai bersama HTTP dan websocket.
- Pengiriman Expo push memakai timeout 10 detik agar broadcast admin tidak menggantung.
- Test handshake Socket.IO (`tests/socket.test.ts`): token salah/refresh token/user nonaktif ditolak, user valid terhubung.

### 2026-11-25 — Harga dalam format Rupiah
- Helper `formatRupiah` di `src/utils/currency.ts` (`150000` → `"Rp 150.000"`, tanpa sen).
- Field angka tetap dikirim; ditambah field teks: `price_formatted` pada tipe tiket di endpoint event publik, `unit_price_formatted`/`subtotal_formatted` per item dan `subtotal_formatted` pada cart, serta `subtotal_formatted`, `discount_formatted`, `service_fee_formatted`, `tax_formatted`, `total_formatted` pada response checkout.

### 2026-11-25 — Gelombang otomatis
- Tiket gelombang N baru bisa dimasukkan ke cart setelah semua tipe tiket gelombang < N di festival yang sama habis terjual, nonaktif, atau lewat `sale_end_at` (`cartRules.isWaveOpen`). Jika belum, cart menolak dengan `409` "Gelombang ini belum dibuka".
- Pengecekan ada di transaksi Serializable saat menambah item cart; reservasi yang sudah ada tetap bisa di-checkout.

### 2026-11-25 — Gelombang tiket
- Field baru `ticket_types.wave` (default `1`); migrasi `20261125090000_add_ticket_wave`.
- `POST /organizer/tickets` kini bisa dipakai saat festival `published` (selama belum berakhir) untuk menambah gelombang baru; saat `pending_review` tetap ditolak. Hapus tiket dan ubah harga tetap hanya saat `draft`/`rejected`.
- `wave` ditampilkan di endpoint event publik dan daftar tiket organizer, diurutkan per gelombang. Swagger body tiket kini mencantumkan `wave`, `sale_start_at`, `sale_end_at`.

### 2026-11-24 — Check-in lengkap
- Error code spesifik per kondisi scan: `TICKET_NOT_FOUND`, `WRONG_EVENT`, `CHECKIN_NOT_OPEN`, `CHECKIN_CLOSED`, `TICKET_UNPAID`, `TICKET_CANCELLED`, `TICKET_EXPIRED`, `TICKET_USED`, `CHECKIN_FORBIDDEN`, `EVENT_NOT_FOUND`.
- Jendela check-in: `gate_open_at` (atau `start_at`) sampai `end_at` event.
- Format `qr_token` divalidasi (43 karakter base64url) sebelum menyentuh database.
- Migrasi `20261124120000_add_checkin_audit`: kolom `tickets.checked_in_by` dan `ticket_scans.event_id`.
- Test untuk setiap kondisi scan, termasuk bahwa validasi gagal tidak mengubah status tiket.

### 2026-11-24 — E-ticket, QR, dan check-in
- E-ticket diterbitkan saat order menjadi PAID: satu record per unit, `ticket_code` (UUID acak) dan `qr_token` (32 byte acak) unik. Tabel `tickets` kini berelasi langsung ke `orders` dan `ticket_types`, dengan kolom `sequence` dan constraint unik `(order_item_id, sequence)`; penerbitan memakai `skipDuplicates` sehingga webhook yang diproses ulang tidak menambah tiket.
- Migrasi `20261124090000_add_eticket_relations` (backfill `order_id`, `ticket_type_id`, `sequence` untuk baris lama).
- Module baru `ticket`: `GET /api/v1/me/tickets` dan `GET /api/v1/me/tickets/:ticketId` (buyer, hanya order PAID, QR sebagai PNG data URL dari `qr_token`).
- Module baru `check-in`: `POST /api/v1/check-in` memvalidasi token, event, status order, dan status tiket dalam satu transaksi dengan row lock; scan dicatat ke `ticket_scans`, check-in sukses ke audit log.
- Dependency baru `qrcode`. Test baru di `tests/eticket.test.ts`.
- Belum termasuk: pengiriman e-ticket lewat email (subtask terpisah).

### 2026-11-23 — Konsistensi gaya kode antar module
- Semua module mengikuti gaya `auth`: handler controller bertipe `(req: Request, res: Response)`, service dibuat dengan repository eksplisit, tanpa helper `getUserId`/`getIdParam`.
- Validasi body dipindah dari controller ke `validate(schema)` di route untuk `admin`, `organizer`, `cart`, dan `payment`; validasi query tetap `parseSchema` di controller.
- Route `organizer`, `cart`, dan `payment` memakai `router.use(authenticate, authorize(...))` dan pengelompokan komentar seperti `auth`/`admin`.
- Tipe input organizer dipindah ke `organizer.types.ts`; `interface` di `cart.types.ts` dan `payment.types.ts` diganti `export type`.
- `AdminRepository` dirapikan menjadi query multiline dan `tx: Prisma.TransactionClient` eksplisit (tanpa perubahan logika).
- Catatan perilaku: pada route `organizer` dan `cart`, autentikasi kini dicek sebelum validasi ID, sehingga request tanpa token dengan ID tidak valid mendapat `401` (sebelumnya `400`).

### 2026-11-23 — Pembayaran Midtrans Snap (Sandbox)
- Module baru `payment`: `POST /api/v1/payments/:orderId` membuat transaksi Snap dari order `pending` milik buyer. `order_id` = `order_number`, `gross_amount` dihitung server (total order dibulatkan ke rupiah), dan expiry Snap disamakan dengan `expired_at` order. Baris order di-lock agar tidak ada transaksi ganda; bila Midtrans gagal, slot payment dihapus agar bisa dicoba lagi.
- `POST /api/v1/payments/midtrans/webhook`: verifikasi `signature_key` (timing-safe), cocokkan `gross_amount`, simpan setiap notifikasi ke `payment_logs`, lalu perbarui payment + order + stok + tiket dalam satu transaksi `Serializable`. Transisi status hanya maju (pending → final, settlement → refunded), jadi notifikasi duplikat tidak mengubah apa pun.
- E-ticket (`tickets`) diterbitkan hanya saat pembayaran terverifikasi (settlement / capture accept).
- Migrasi `20261123090000_add_midtrans_payment`: enum `PaymentStatus` + `cancelled`, kolom `snap_token`, `redirect_url`, dan `transaction_id` diganti nama menjadi `provider_transaction_id` (unik).
- `CartRepository`: helper `runSerializable`, `lockTicketType`, dan `releasePendingOrder` diekspor untuk dipakai ulang oleh module payment (perilaku cart tidak berubah).
- Env baru `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION`; Swagger tag Payments; folder Payments di Postman.

### 2026-11-23 — Health check
- Endpoint publik `GET /api/v1/health` (module `health`) untuk uptime monitor / load balancer: mengecek koneksi database dengan `SELECT 1`, mengembalikan `200` bila normal dan `503` bila database tidak terjangkau. Detail error database tidak dibocorkan.

### 2026-11-23 — Perbaikan bug & konsistensi
- **Alur event**: endpoint baru `POST /organizer/event/:id/submit` (`draft`/`rejected` → `pending_review`); sebelumnya event tidak pernah bisa dipublikasikan. Event yang sudah diajukan/published tidak bisa diubah; harga tiket terkunci.
- **Keamanan token**: access & refresh token kini membawa klaim `type`; refresh token tidak lagi diterima sebagai access token (dan sebaliknya). Token lama tanpa `type` harus login ulang.
- **Organizer**: operasi tulis mewajibkan status `verified`; approve admin juga menolak organizer yang belum terverifikasi.
- **Error handling**: kode status validasi menjadi `400` (sesuai konvensi); error Prisma P2002/P2003 → `409`, P2025 → `404`, P2034 → `409`; JSON rusak → `400`, body terlalu besar → `413`; route tak dikenal → JSON `404`.
- **Cart**: khusus role `buyer`; cek periode jual event dan `end_at`; `max_purchase` lintas order; voucher dikembalikan saat order expired; retry otomatis untuk konflik transaksi Serializable; aturan bisnis (sellable, voucher, total) dipindah ke service.
- **User**: validasi body `PUT /users/:id` dan `PATCH /users/:id/profile`; ganti email mewajibkan verifikasi ulang dan mencabut sesi; perubahan role diaudit; `GET /users` berpagination; `DELETE /users/:id` menjadi soft delete (sebelumnya selalu gagal karena foreign key).
- **Organizer delete**: hapus event/tiket ikut membersihkan item cart; ditolak `409` bila sudah ada order.
- **Lainnya**: verifikasi email atomik; halaman reset password diperbaiki; token one-time tidak lagi tercatat di log request; `SMTP_SECURE` dan `REFRESH_TOKEN_TTL_DAYS` dipakai konsisten; rate limit per IP + opsi `TRUST_PROXY`; filter `date` divalidasi; nilai Decimal (uang) selalu dikirim sebagai number; helper validasi & `paginationSchema` disatukan di `src/utils/validation.ts`.

### 2026-11-22 — Cart, ticket locking, dan checkout order

- Menambahkan modul `cart` pada `/api/v1/cart`: melihat keranjang, menambah/memperbarui item, menghapus item, dan checkout.
- Penambahan item membuat reservasi tiket sementara selama 15 menit melalui tabel `ticket_locks`; item yang dihapus atau kadaluarsa tidak lagi menahan kuota.
- Checkout memakai Prisma interactive transaction ber-isolasi `Serializable` dan row lock PostgreSQL (`FOR UPDATE`) untuk tipe tiket serta voucher. Stok hanya ditambah untuk order pending yang berhasil dibuat; order pending yang kadaluarsa dilepas secara aman pada transaksi cart/checkout berikutnya.
- Checkout menghitung dan menyimpan snapshot `subtotal`, diskon voucher, admin fee Rp2.500, PPN 11%, dan `total`; voucher divalidasi untuk masa aktif, kuota global, dan satu kali penggunaan per user.
- Menambahkan migrasi `20261122093000_add_ticket_locks` dan dokumentasi Swagger untuk endpoint Cart.
- Menyelaraskan struktur modul Cart dengan modul lain: route → controller → service → repository, pola parsing validasi controller, dan middleware per endpoint.
- Merapikan gaya `CartRepository` agar mengikuti repository lain: pemanggilan Prisma, transaction client eksplisit, dan query multiline yang mudah ditinjau.
- Menyamakan gaya file Cart lainnya (service, route, dan Swagger) dengan pola modul yang telah ada tanpa mengubah kontrak endpoint.
- Menambahkan pemeriksaan ulang periode penjualan saat checkout, nomor order berbasis UUID kriptografis, dan audit untuk pembuatan maupun expiry order.

### 2026-11-22 — OWASP Top 10 baseline

- Menambahkan kontrol baseline OWASP Top 10: pembatasan request global API, pembatasan algoritme JWT ke HS256, validasi klaim JWT, pengamanan error autentikasi, pembersihan bucket rate limit, dan penghapusan header `X-Powered-By`.
- Menambahkan pemetaan kontrol OWASP Top 10 di `src/docs/security.md`.

### 2026-11-22 — Middleware authentication & authorization

- Mengganti nama middleware menjadi `authenticate`, `authorize`, dan `authorizeSelfOrRole` agar peran autentikasi, otorisasi role, serta otorisasi kepemilikan lebih jelas.

### 2026-11-21 — Pendaftaran organizer

- Menambahkan `POST /api/v1/auth/register-organizer` untuk pendaftaran langsung dari website sebagai role `organizer` dengan status `pending`.
- Pendaftaran organizer membuat user, profil, organisasi, dan token verifikasi email dalam satu transaksi database; organizer harus verifikasi email dan menunggu persetujuan admin.

### 2026-11-21 — Build reliability

- Memperbaiki script `npm run build` agar menggunakan konfigurasi TypeScript yang tersedia (`tsconfig.json`), sehingga build produksi menghasilkan output `dist/`.

### 2026-11-14 — Admin approval & system monitoring

- Menambahkan modul `admin` dengan akses khusus role admin di prefix `/api/v1/admin`.
- Menambahkan approval event `pending_review` yang mempublikasikan event dan menyimpan jejak audit.
- Menambahkan manajemen status user dan organizer, dashboard monitoring keseluruhan, serta log transaksi order/pembayaran.
- Menambahkan dokumentasi Swagger untuk seluruh endpoint admin.
- Menyamakan struktur controller, service, repository, dan tipe query modul admin dengan konvensi modular proyek.
- Menambahkan Postman Collection JSON untuk seluruh endpoint Auth, User, Event, Organizer, dan Admin.

### 2026-11-13 — Struktur modular per domain

- Memindahkan modul `auth`, `user`, `event`, dan `organizer` ke `src/modules/<domain>/`.
- Mempertahankan alur dependency Route → Controller → Service → Repository → Prisma di dalam setiap module.

### 2026-11-13 — Organizer festival & ticket management

- Menyesuaikan email verifikasi pendaftaran dengan branding Tixo dan tombol aktivasi akun.
- Menambahkan CRUD festival milik organizer pada `/api/v1/organizer/event` beserta pemeriksaan kepemilikan pada service.
- Menambahkan CRUD tiket dan manajemen kuota pada `/api/v1/organizer/tickets`; kuota tidak dapat diturunkan di bawah tiket yang sudah terjual dan entitas yang sudah terjual tidak dapat dihapus.
- Menambahkan monitoring penjualan per festival pada `GET /api/v1/organizer/event/:id/sales`, termasuk order paid, pendapatan, kuota, dan perincian per tipe tiket.

### 2026-11-12 — Security hardening & company documentation

- Menambahkan dokumentasi standar perusahaan di `docs/`: PRD, engineering standards, arsitektur, kontrak API, keamanan, testing, dan runbook.
- Menyimpan dan melakukan lookup token reset password serta verifikasi email dalam bentuk hash; token verifikasi dan reset kini single-use secara atomik, dan reset password mencabut refresh token aktif.
- Memperbaiki form reset password agar memakai base path `/api/v1`, menangani token kosong, dan melakukan HTML escaping terhadap token pada halaman browser.
- Menambahkan validasi path ID numerik, membatasi detail event publik ke event published, dan memindahkan query principal auth ke repository.
- Menambahkan CORS, Helmet, body limit, rate limiting auth, serta dependensi dan lockfile yang diperlukan.

### 2026-11-09 — Automated testing

- Menambahkan konfigurasi Vitest dengan environment Node, coverage V8, serta command `test`, `test:watch`, dan `test:coverage`.
- Menambahkan test HTTP dengan Supertest dan unit test service dengan repository mock.
- Menambahkan helper Prisma mock berbasis `vitest-mock-extended` dengan reset otomatis per test.

### Prisma client output & request logger

- Output Prisma Client dipindah ke `src/generated/prisma`; `src/config/database.ts` dihapus dan digantikan singleton `src/lib/prisma.ts`.
- Semua modul (`index`, repository, middleware, types) diarahkan ke `src/lib/prisma.ts` agar hanya ada satu instance Prisma Client.
- Folder lama `prisma/generated` dihapus dan `.gitignore` disesuaikan (`/src/generated/prisma`, `dist`).
- Menambahkan middleware `requestLogger` yang otomatis mencatat setiap endpoint yang di-hit (method, URL, status, durasi).
- Menambahkan script database di `package.json`: `db:generate`, `db:validate`, `db:migrate`, `db:deploy`, `db:studio`.

### API v1 & integrasi Swagger

- Semua endpoint dipindah ke prefix `/api/v1`.
- Menambahkan Swagger UI (`/api-docs`) dengan dokumentasi lengkap per section (Auth, Users).
- Menyatukan route email-verification & password-reset ke dalam `auth.route.ts`.
- Menambahkan `CLIENT_URL` untuk link email verifikasi & reset kata sandi.
- Menyesuaikan timeout koneksi database (30s) untuk kompatibilitas Neon serverless.
- Menghapus kontroler terpisah `email-verification` & `password-reset` (digabung ke `AuthController`).

### 2026-09-17 — Auth refactor

- Refactor auth ke pola berlapis: `Controller → UserService → AuthRepository → Prisma`.
- Pemisahan tanggung jawab: controller hanya menangani HTTP, service menjalankan business rules, repository menjadi satu-satunya pintu ke database.
- `AuthRepository` menyediakan operasi lengkap: `findAll`, `findById`, `findByUsername`, `findByEmail`, `create`, `update`, `delete`, serta `createBuyerUser`, `createRefreshToken`, `findRefreshToken`, `revokeRefreshToken`, `revokeAllUserRefreshTokens`.
- `UserService` memiliki metode `getAll`, `getById`, `register`, `login`, `getProfile`, `refresh`, `logout`.

### 2026-09-17 — Schema database

- Menambahkan schema Prisma lengkap untuk master data, autentikasi, organizer, event, ticketing, cart, order, pembayaran, ticket check-in, dan sistem pendukung.
- Menambahkan enum status untuk organizer, event, tiket, order, pembayaran, notifikasi, audit, dan gender.
- Memperbaiki primary key, foreign key, relasi, indeks, serta field nullable sesuai rancangan database.
- Menambahkan migrasi awal `20260917030615_init_full_schema`.
- Menghasilkan Prisma Client ke `src/generated/prisma`.

### 2026-11-08 — Event list & detail endpoints

- Menambahkan modul `event` mengikuti pola berlapis: `Route → Controller → Service → Repository → Prisma`.
- `GET /api/v1/events`: daftar event dengan pagination (`page`, `limit` maks 100) dan filter opsional (`search`, `location`, `date`, `category`, `min_price`, `max_price`, `upcoming`).
- `GET /api/v1/events/filters`: kategori dan kota yang tersedia dari event published yang belum dimulai.
- `GET /api/v1/events/:id`: detail event beserta daftar jenis tiket yang aktif.
- File baru: `types/event.ts`, `repositories/event.repository.ts`, `services/event.service.ts`, `controllers/event.controller.ts`, `routes/event.route.ts`, `validations/event.validation.ts`, `config/swagger/event.paths.ts`.
- Route didaftarkan di `src/index.ts` (`/api/v1/events`) dan Swagger tag `Events` ditambahkan di `src/config/swagger.ts`.
