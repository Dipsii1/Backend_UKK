import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "./helpers/prisma.mock.js";
import { env } from "../src/config/env.js";

// Controller diuji lewat route asli (auth, role guard, validasi), dengan service diganti mock.
const services = vi.hoisted(() => {
  const fns = new Map<string, ReturnType<typeof vi.fn>>();
  const fn = (key: string) => {
    if (!fns.has(key)) fns.set(key, vi.fn());
    return fns.get(key)!;
  };
  const fake = (name: string) =>
    class {
      constructor() {
        return new Proxy({}, { get: (_target, method) => fn(`${name}.${String(method)}`) });
      }
    };
  return { fn, fake };
});

vi.mock("../src/lib/prisma.js", async () => ({ prisma: (await import("./helpers/prisma.mock.js")).prismaMock }));
vi.mock("../src/modules/admin/admin.service.js", () => ({ AdminService: services.fake("admin") }));
vi.mock("../src/modules/organizer/organizer.service.js", () => ({ OrganizerService: services.fake("organizer") }));
vi.mock("../src/modules/cart/cart.service.js", () => ({ CartService: services.fake("cart"), cartRules: {} }));
vi.mock("../src/modules/payment/payment.service.js", () => ({ PaymentService: services.fake("payment"), paymentRules: {} }));
vi.mock("../src/modules/check-in/check-in.service.js", () => ({ CheckInService: services.fake("checkIn"), checkInRules: {} }));
vi.mock("../src/modules/ticket/ticket.service.js", () => ({ TicketService: services.fake("ticket") }));
vi.mock("../src/modules/order/order.service.js", () => ({ OrderService: services.fake("order") }));
vi.mock("../src/modules/notification/notification.service.js", () => ({ NotificationService: services.fake("notification") }));
vi.mock("../src/modules/analytics/analytics.service.js", () => ({ AnalyticsService: services.fake("analytics") }));
vi.mock("../src/modules/seat-map/seat-map.service.js", () => ({ SeatMapService: services.fake("seatMap") }));
vi.mock("../src/modules/master-data/master-data.service.js", () => ({ MasterDataService: services.fake("master") }));

const { app } = await import("../src/index.js");

const ids = { buyer: 1n, admin: 2n, organizer: 3n } as const;
type Role = keyof typeof ids;
const tokenFor = (role: Role) => jwt.sign({ sub: ids[role].toString(), type: "access" }, env.JWT_SECRET, { expiresIn: "15m" });

beforeEach(() => {
  prismaMock.users.findUnique.mockImplementation((async ({ where }: { where: { id: bigint } }) => {
    const role = (Object.keys(ids) as Role[]).find((key) => ids[key] === where.id);
    return role ? { id: where.id, is_active: true, email_verified: true, role: { name: role } } : null;
  }) as never);
});

type Case = {
  role: Role | null;
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
  body?: object;
  service: string;
  returns?: unknown;
  status: number;
  args?: unknown[];
};

const order = { id: 9n, subtotal: 100000, discount: 0, service_fee: 5000, tax: 11550, total: 116550 };
const event = { category_id: "1", venue_id: "1", title: "Festival", slug: "festival", start_at: "2026-12-01T10:00:00Z", end_at: "2026-12-01T20:00:00Z" };
const notification = { order_id: "ORD-9", status_code: "200", gross_amount: "116550.00", signature_key: "a".repeat(128), transaction_status: "settlement" };

const cases: Case[] = [
  // Admin
  { role: "admin", method: "get", path: "/api/v1/admin/events?page=1&status=pending_review", service: "admin.listEvents", status: 200 },
  { role: "admin", method: "put", path: "/api/v1/admin/event/5/approve", service: "admin.approveEvent", status: 200, args: [5n, ids.admin] },
  { role: "admin", method: "get", path: "/api/v1/admin/events?status=pending_review&search=jazz", service: "admin.listEvents", status: 200, args: [{ page: 1, limit: 10, status: "pending_review", search: "jazz" }] },
  { role: "admin", method: "put", path: "/api/v1/admin/event/5/reject", body: { reason: "Izin keramaian sudah kedaluwarsa" }, service: "admin.rejectEvent", status: 200, args: [5n, ids.admin, "Izin keramaian sudah kedaluwarsa"] },
  { role: "admin", method: "get", path: "/api/v1/admin/users?is_active=true", service: "admin.listUsers", status: 200 },
  { role: "admin", method: "patch", path: "/api/v1/admin/users/4/status", body: { is_active: false }, service: "admin.updateUserStatus", status: 200, args: [4n, false, ids.admin] },
  { role: "admin", method: "get", path: "/api/v1/admin/organizers", service: "admin.listOrganizers", status: 200 },
  { role: "admin", method: "get", path: "/api/v1/admin/organizers/4/documents", service: "admin.getOrganizerDocuments", status: 200, args: [4n] },
  { role: "admin", method: "get", path: "/api/v1/admin/event/5/documents", service: "admin.getEventDocuments", status: 200, args: [5n] },
  { role: "admin", method: "patch", path: "/api/v1/admin/organizers/4/status", body: { status: "verified" }, service: "admin.updateOrganizerStatus", status: 200, args: [4n, "verified", ids.admin] },
  { role: "admin", method: "get", path: "/api/v1/admin/dashboard", service: "admin.getDashboard", status: 200 },
  { role: "admin", method: "get", path: "/api/v1/admin/dashboard/charts?interval=week&start_date=2026-11-01&end_date=2026-11-30", service: "analytics.getAdminCharts", status: 200, args: [{ interval: "week", start_date: "2026-11-01", end_date: "2026-11-30" }] },
  { role: "admin", method: "get", path: "/api/v1/admin/transaction-logs?status=paid", service: "admin.listTransactionLogs", status: 200 },
  { role: "admin", method: "get", path: "/api/v1/admin/vouchers?is_active=true", service: "admin.listPlatformVouchers", status: 200, args: [{ page: 1, limit: 10, is_active: true }] },
  { role: "admin", method: "post", path: "/api/v1/admin/vouchers", body: { code: "tixo10", discount_type: "percentage", discount_value: 10 }, service: "admin.createPlatformVoucher", status: 201, args: [{ code: "tixo10", discount_type: "percentage", discount_value: 10 }] },
  { role: "admin", method: "patch", path: "/api/v1/admin/vouchers/6", body: { is_active: false }, service: "admin.setPlatformVoucherActive", status: 200, args: [6n, false] },
  { role: "admin", method: "delete", path: "/api/v1/admin/vouchers/6", service: "admin.deletePlatformVoucher", status: 200, args: [6n] },
  { role: "admin", method: "get", path: "/api/v1/admin/audit-logs?action=update&user_id=2", service: "admin.listAuditLogs", status: 200, args: [{ page: 1, limit: 10, action: "update", user_id: 2n }] },
  { role: "admin", method: "get", path: "/api/v1/admin/activity-logs", service: "admin.listActivityLogs", status: 200, args: [{ page: 1, limit: 10 }] },
  // Master data
  { role: "admin", method: "get", path: "/api/v1/admin/cities?province_id=3&search=band", service: "master.list", status: 200, args: ["cities", { page: 1, limit: 10, province_id: 3n, search: "band" }] },
  { role: "admin", method: "post", path: "/api/v1/admin/categories", body: { name: "Jazz" }, service: "master.create", status: 201, args: ["categories", { name: "Jazz" }] },
  { role: "admin", method: "post", path: "/api/v1/admin/countries", body: { code: "id", name: "Indonesia" }, service: "master.create", status: 201, args: ["countries", { code: "ID", name: "Indonesia" }] },
  { role: "admin", method: "patch", path: "/api/v1/admin/venues/4", body: { capacity: 5000 }, service: "master.update", status: 200, args: ["venues", 4n, { capacity: 5000 }] },
  { role: "admin", method: "delete", path: "/api/v1/admin/banners/2", service: "master.remove", status: 200, args: ["banners", 2n] },
  { role: null, method: "get", path: "/api/v1/banners", service: "master.listActiveBanners", status: 200 },
  // Organizer
  { role: "organizer", method: "get", path: "/api/v1/organizer/categories", service: "organizer.listCategories", status: 200 },
  { role: "organizer", method: "get", path: "/api/v1/organizer/cities", service: "organizer.listCities", status: 200 },
  { role: "organizer", method: "get", path: "/api/v1/organizer/profile", service: "organizer.getProfile", status: 200, args: [ids.organizer] },
  { role: "organizer", method: "get", path: "/api/v1/organizer/event?page=2", service: "organizer.listEvents", status: 200, args: [ids.organizer, 2, 10] },
  { role: "organizer", method: "post", path: "/api/v1/organizer/event", body: event, service: "organizer.createEvent", status: 201 },
  { role: "organizer", method: "get", path: "/api/v1/organizer/event/5", service: "organizer.getEvent", status: 200, args: [ids.organizer, 5n] },
  { role: "organizer", method: "patch", path: "/api/v1/organizer/event/5", body: { title: "Baru" }, service: "organizer.updateEvent", status: 200 },
  { role: "organizer", method: "delete", path: "/api/v1/organizer/event/5", service: "organizer.deleteEvent", status: 204 },
  { role: "organizer", method: "post", path: "/api/v1/organizer/event/5/submit", service: "organizer.submitEvent", status: 200 },
  { role: "organizer", method: "get", path: "/api/v1/organizer/event/5/documents", service: "organizer.listEventDocuments", status: 200, args: [ids.organizer, 5n] },
  { role: "organizer", method: "get", path: "/api/v1/organizer/event/5/tickets", service: "organizer.listTickets", status: 200 },
  { role: "organizer", method: "get", path: "/api/v1/organizer/event/5/sales", service: "organizer.getSales", status: 200 },
  { role: "organizer", method: "get", path: "/api/v1/organizer/finance?start_date=2026-12-01&end_date=2026-12-05", service: "organizer.getFinance", status: 200, args: [ids.organizer, { from: new Date("2026-12-01T00:00:00+07:00"), to: new Date("2026-12-06T00:00:00+07:00") }] },
  { role: "organizer", method: "get", path: "/api/v1/organizer/finance?start_date=salah", service: "organizer.getFinance", status: 200, args: [ids.organizer, { from: undefined, to: undefined }] },
  { role: "organizer", method: "get", path: "/api/v1/organizer/event/5/seat-map", service: "seatMap.getOrganizerMap", status: 200, args: [ids.organizer, 5n] },
  { role: "organizer", method: "put", path: "/api/v1/organizer/event/5/seat-map", body: { width: 1600, height: 1000, sections: [], seats: [] }, service: "seatMap.save", status: 200, args: [ids.organizer, 5n, { width: 1600, height: 1000, sections: [], seats: [] }] },
  { role: "organizer", method: "get", path: "/api/v1/organizer/dashboard/charts?event_id=5", service: "analytics.getOrganizerCharts", status: 200, args: [ids.organizer, { interval: "day", event_id: 5n }] },
  { role: "organizer", method: "get", path: "/api/v1/organizer/tickets/7", service: "organizer.getTicket", status: 200, args: [ids.organizer, 7n] },
  { role: "organizer", method: "post", path: "/api/v1/organizer/tickets", body: { event_id: "5", name: "VIP", price: 100000, quota: 10 }, service: "organizer.createTicket", status: 201 },
  { role: "organizer", method: "patch", path: "/api/v1/organizer/tickets/7", body: { quota: 20 }, service: "organizer.updateTicket", status: 200, args: [ids.organizer, 7n, { quota: 20 }] },
  { role: "organizer", method: "delete", path: "/api/v1/organizer/tickets/7", service: "organizer.deleteTicket", status: 204 },
  // Buyer: cart, payment, tickets
  { role: "buyer", method: "get", path: "/api/v1/cart", service: "cart.getCart", status: 200, args: [ids.buyer] },
  { role: "buyer", method: "put", path: "/api/v1/cart/items", body: { ticket_type_id: "7", quantity: 2 }, service: "cart.setItem", status: 200, args: [ids.buyer, { ticket_type_id: 7n, quantity: 2 }] },
  { role: "buyer", method: "delete", path: "/api/v1/cart/items/7", service: "cart.removeItem", status: 204, args: [ids.buyer, 7n] },
  { role: "buyer", method: "post", path: "/api/v1/cart/checkout", body: {}, service: "cart.checkout", returns: order, status: 201 },
  { role: "buyer", method: "post", path: "/api/v1/payments/9", body: { method: "bca_va" }, service: "payment.createTransaction", returns: { created: true, data: {} }, status: 201, args: [ids.buyer, 9n, "bca_va"] },
  { role: "buyer", method: "post", path: "/api/v1/payments/9", body: { method: "qris" }, service: "payment.createTransaction", returns: { created: false, data: {} }, status: 200 },
  { role: "buyer", method: "post", path: "/api/v1/payments/9/sync", service: "payment.syncTransaction", returns: { order_status: "paid" }, status: 200, args: [ids.buyer, 9n] },
  { role: null, method: "post", path: "/api/v1/payments/midtrans/webhook", body: notification, service: "payment.handleNotification", returns: { result: "applied" }, status: 200 },
  { role: "buyer", method: "get", path: "/api/v1/me/tickets", service: "ticket.getMyTickets", status: 200, args: [ids.buyer, 1, 10] },
  { role: "buyer", method: "get", path: "/api/v1/me/tickets/21", service: "ticket.getMyTicket", status: 200, args: [ids.buyer, 21n] },
  { role: "buyer", method: "get", path: "/api/v1/me/orders?page=2&limit=5", service: "order.getMyOrders", status: 200, args: [ids.buyer, 2, 5] },
  // Check-in
  { role: "organizer", method: "post", path: "/api/v1/check-in", body: { event_id: "5", qr_token: "a".repeat(43) }, service: "checkIn.checkIn", status: 200, args: [ids.organizer, "organizer", { event_id: 5n, qr_token: "a".repeat(43) }] },
  // Notifications
  { role: "buyer", method: "get", path: "/api/v1/notifications", service: "notification.getMine", status: 200, args: [ids.buyer, 1, 10] },
  { role: "buyer", method: "patch", path: "/api/v1/notifications/4/read", service: "notification.markRead", status: 200, args: [ids.buyer, 4n] },
  { role: "buyer", method: "post", path: "/api/v1/notifications/push-tokens", body: { token: "ExponentPushToken[abc]" }, service: "notification.registerPushToken", status: 201, args: [ids.buyer, "ExponentPushToken[abc]"] },
  { role: "buyer", method: "delete", path: "/api/v1/notifications/push-tokens", body: { token: "ExponentPushToken[abc]" }, service: "notification.removePushToken", status: 204 },
  { role: "admin", method: "post", path: "/api/v1/notifications/broadcast", body: { title: "Promo", role: "buyer" }, service: "notification.broadcast", returns: { recipients: 2, push_sent: 1 }, status: 201, args: [ids.admin, { title: "Promo", role: "buyer" }] },
];

describe("Controllers via HTTP routes", () => {
  it.each(cases)("$method $path -> $status ($service)", async ({ role, method, path, body, service, returns, status, args }) => {
    const fn = services.fn(service);
    fn.mockResolvedValue(returns ?? { ok: true });

    let req = request(app)[method](path);
    if (role) req = req.set("Authorization", `Bearer ${tokenFor(role)}`);
    const response = await (body ? req.send(body) : req);

    expect(response.status).toBe(status);
    expect(fn).toHaveBeenCalledTimes(1);
    if (args) expect(fn).toHaveBeenCalledWith(...args);
  });

  it("uploads one event document and validates the document type", async () => {
    const upload = services.fn("organizer.uploadEventDocument").mockResolvedValue({ type: "venue_permit" });
    const send = (type: string) =>
      request(app).put(`/api/v1/organizer/event/5/documents/${type}`).set("Authorization", `Bearer ${tokenFor("organizer")}`)
        .attach("file", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), { filename: "izin.png", contentType: "image/png" });

    expect((await send("venue_permit")).status).toBe(200);
    expect(upload).toHaveBeenCalledWith(ids.organizer, 5n, "venue_permit", expect.objectContaining({ originalname: "izin.png", mimetype: "image/png" }));
    expect((await send("passport")).status).toBe(400);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("uploads an event banner/poster and validates the image kind", async () => {
    const upload = services.fn("organizer.uploadEventImage").mockResolvedValue({ banner: "https://img" });
    const send = (kind: string) =>
      request(app).put(`/api/v1/organizer/event/5/images/${kind}`).set("Authorization", `Bearer ${tokenFor("organizer")}`)
        .attach("file", Buffer.from([0xff, 0xd8, 0xff, 0xe0]), { filename: "banner.jpg", contentType: "image/jpeg" });

    expect((await send("banner")).status).toBe(200);
    expect(upload).toHaveBeenCalledWith(ids.organizer, 5n, "banner", expect.objectContaining({ originalname: "banner.jpg", mimetype: "image/jpeg" }));
    expect((await send("logo")).status).toBe(400);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("validates the event reject reason and event list status", async () => {
    const admin = `Bearer ${tokenFor("admin")}`;
    expect((await request(app).put("/api/v1/admin/event/5/reject").set("Authorization", admin).send({ reason: "kurang" })).status).toBe(400);
    expect((await request(app).put("/api/v1/admin/event/5/reject").set("Authorization", admin).send({})).status).toBe(400);
    expect((await request(app).get("/api/v1/admin/events?status=unknown").set("Authorization", admin)).status).toBe(400);
    expect(services.fn("admin.rejectEvent")).not.toHaveBeenCalled();
    expect(services.fn("admin.listEvents")).not.toHaveBeenCalled();
  });

  it("formats checkout money fields as Rupiah", async () => {
    services.fn("cart.checkout").mockResolvedValue(order);

    const response = await request(app).post("/api/v1/cart/checkout").set("Authorization", `Bearer ${tokenFor("buyer")}`).send({});

    expect(response.body.data).toMatchObject({ total: 116550, total_formatted: "Rp 116.550", service_fee_formatted: "Rp 5.000" });
  });

  it("rejects invalid chart query and sets private cache header", async () => {
    const invalid = await request(app).get("/api/v1/admin/dashboard/charts?interval=year").set("Authorization", `Bearer ${tokenFor("admin")}`);
    expect(invalid.status).toBe(400);
    expect(services.fn("analytics.getAdminCharts")).not.toHaveBeenCalled();

    services.fn("analytics.getOrganizerCharts").mockResolvedValue({ charts: {} });
    const ok = await request(app).get("/api/v1/organizer/dashboard/charts").set("Authorization", `Bearer ${tokenFor("organizer")}`);
    expect(ok.headers["cache-control"]).toBe("private, max-age=60");
  });

  it("validates master data and voucher bodies", async () => {
    const admin = `Bearer ${tokenFor("admin")}`;
    expect((await request(app).patch("/api/v1/admin/tags/1").set("Authorization", admin).send({})).status).toBe(400);
    expect((await request(app).post("/api/v1/admin/banners").set("Authorization", admin).send({ image: "bukan-url" })).status).toBe(400);
    expect((await request(app).post("/api/v1/admin/vouchers").set("Authorization", admin).send({ code: "x", discount_type: "fixed", discount_value: 1 })).status).toBe(400);
    expect((await request(app).get("/api/v1/admin/categories").set("Authorization", `Bearer ${tokenFor("organizer")}`)).status).toBe(403);
    expect(services.fn("master.update")).not.toHaveBeenCalled();
    expect(services.fn("master.list")).not.toHaveBeenCalled();
  });

  it("blocks other roles before reaching the controller", async () => {
    const forbidden = [
      request(app).get("/api/v1/admin/dashboard").set("Authorization", `Bearer ${tokenFor("organizer")}`),
      request(app).get("/api/v1/organizer/event").set("Authorization", `Bearer ${tokenFor("buyer")}`),
      request(app).get("/api/v1/cart").set("Authorization", `Bearer ${tokenFor("organizer")}`),
      request(app).post("/api/v1/check-in").set("Authorization", `Bearer ${tokenFor("buyer")}`).send({ event_id: "5", qr_token: "a".repeat(43) }),
    ];

    for (const response of await Promise.all(forbidden)) expect(response.status).toBe(403);
    expect(services.fn("admin.getDashboard")).not.toHaveBeenCalled();
    expect(services.fn("checkIn.checkIn")).not.toHaveBeenCalled();
  });
});
