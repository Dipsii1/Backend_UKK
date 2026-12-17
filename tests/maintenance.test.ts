import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { prismaMock } from "./helpers/prisma.mock.js";
import { env } from "../src/config/env.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { CartRepository } from "../src/modules/cart/cart.repository.js";
import { cartRules } from "../src/modules/cart/cart.service.js";
import { EventRepository } from "../src/modules/event/event.repository.js";

vi.mock("../src/lib/prisma.js", async () => ({ prisma: (await import("./helpers/prisma.mock.js")).prismaMock }));

describe("errorHandler in production", () => {
  const originalEnv = env.NODE_ENV;
  afterEach(() => {
    env.NODE_ENV = originalEnv;
  });

  it("logs unexpected errors but never sends the stack trace to the client", () => {
    env.NODE_ENV = "production";
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = { status: vi.fn().mockReturnThis(), type: vi.fn().mockReturnThis(), send: vi.fn() };
    const error = new Error("db connection lost");

    errorHandler(error, { method: "POST", path: "/api/v1/cart/checkout" } as Request, res as unknown as Response, vi.fn());

    expect(logSpy).toHaveBeenCalledWith("[INTERNAL_ERROR] POST /api/v1/cart/checkout:", error);
    expect(res.status).toHaveBeenCalledWith(500);
    const body = JSON.parse(res.send.mock.calls[0][0]);
    expect(body).toMatchObject({ success: false, code: "INTERNAL_ERROR" });
    expect(JSON.stringify(body)).not.toContain("db connection lost");
  });
});

describe("Stale order expiry job", () => {
  it("releases stock of expired pending orders in a serializable transaction without any cart activity", async () => {
    prismaMock.$transaction.mockImplementation(((fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock)) as never);
    prismaMock.orders.findMany.mockResolvedValue([
      { id: 9n, order_number: "ORD-9", user_id: 1n, orderItems: [{ ticket_type_id: 5n, quantity: 2 }] },
    ] as never);
    prismaMock.orders.updateMany.mockResolvedValue({ count: 1 } as never);
    prismaMock.seat_reservations.findMany.mockResolvedValue([] as never);

    await expect(new CartRepository(cartRules).expireStaleOrders()).resolves.toEqual([
      { userId: 1n, orderId: 9n, orderNumber: "ORD-9" },
    ]);

    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(prismaMock.orders.updateMany).toHaveBeenCalledWith({
      where: { expired_at: { lte: expect.any(Date) }, id: 9n, status: "pending" },
      data: { status: "expired" },
    });
    expect(prismaMock.ticket_types.update).toHaveBeenCalledWith({ where: { id: 5n }, data: { sold: { decrement: 2 } } });
    expect(prismaMock.voucher_usages.deleteMany).toHaveBeenCalledWith({ where: { order_id: 9n } });
    expect(prismaMock.notifications.create).toHaveBeenCalledWith({
      data: {
        user_id: 1n,
        title: "Pesanan kedaluwarsa",
        message: "Waktu pembayaran pesanan ORD-9 sudah habis.",
        type: "order",
        reference_type: "order",
        reference_id: 9n,
      },
    });
  });

  it("gives orders with a Snap transaction 5 minutes of grace so the Midtrans sync can record late payments", async () => {
    prismaMock.$transaction.mockImplementation(((fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock)) as never);
    prismaMock.orders.findMany.mockResolvedValue([] as never);
    const before = Date.now();

    await new CartRepository(cartRules).expireStaleOrders();

    const { where } = prismaMock.orders.findMany.mock.calls[0][0] as { where: { OR: { expired_at: { lte: Date }; payments?: unknown }[] } };
    const [graced, withoutSnap] = where.OR;
    expect(before - graced.expired_at.lte.getTime()).toBeGreaterThanOrEqual(5 * 60_000);
    expect(withoutSnap.payments).toEqual({ none: { provider_transaction_id: { not: null } } });
    expect(withoutSnap.expired_at.lte.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("does not release stock twice when another transaction already expired the order", async () => {
    prismaMock.$transaction.mockImplementation(((fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock)) as never);
    prismaMock.orders.findMany.mockResolvedValue([
      { id: 9n, order_number: "ORD-9", user_id: 1n, orderItems: [{ ticket_type_id: 5n, quantity: 2 }] },
    ] as never);
    prismaMock.orders.updateMany.mockResolvedValue({ count: 0 } as never);

    await new CartRepository(cartRules).expireStaleOrders();

    expect(prismaMock.ticket_types.update).not.toHaveBeenCalled();
    expect(prismaMock.notifications.create).not.toHaveBeenCalled();
  });
});

describe("Public event date filter", () => {
  it("treats ?date= as a WIB calendar day, so a 05:00 WIB event is found on its own date", async () => {
    prismaMock.$transaction.mockResolvedValue([[], 0] as never);

    await new EventRepository().findAll({ page: 1, limit: 10, date: "2026-12-01" });

    const where = prismaMock.events.findMany.mock.calls[0][0]!.where!;
    expect(where.start_at).toEqual({ gte: new Date("2026-11-30T17:00:00.000Z"), lte: new Date("2026-12-01T16:59:59.999Z") });
  });
});

describe("Public event upcoming filter", () => {
  it("drops events whose start time already passed, without overriding the WIB date filter", async () => {
    prismaMock.$transaction.mockResolvedValue([[], 0] as never);

    const before = Date.now();
    await new EventRepository().findAll({ page: 1, limit: 10, date: "2026-12-01", upcoming: true });

    const where = prismaMock.events.findMany.mock.calls[0][0]!.where!;
    const notStarted = (Array.isArray(where.AND) ? where.AND[0] : undefined) as unknown as { start_at?: { gte?: Date } } | undefined;
    expect(notStarted?.start_at?.gte?.getTime()).toBeLessThanOrEqual(before);
    expect(where.end_at).toBeUndefined();
    expect(where.start_at).toEqual({ gte: new Date("2026-11-30T17:00:00.000Z"), lte: new Date("2026-12-01T16:59:59.999Z") });
  });

  it("offers only categories of events that have not started yet", async () => {
    prismaMock.event_categories.findMany.mockResolvedValue([] as never);
    prismaMock.cities.findMany.mockResolvedValue([] as never);

    await new EventRepository().findFilterOptions();

    const { events } = prismaMock.event_categories.findMany.mock.calls[0][0]!.where!;
    const visible = (events as { some: Record<string, { start_at?: { gte?: Date } }> }).some;
    expect(visible.start_at?.gte?.getTime()).toBeLessThanOrEqual(Date.now());
    expect(visible.end_at).toBeUndefined();
  });
});
