import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "./helpers/prisma.mock.js";
import { CartRepository } from "../src/modules/cart/cart.repository.js";
import { cartRules } from "../src/modules/cart/cart.service.js";

vi.mock("../src/lib/prisma.js", async () => ({ prisma: (await import("./helpers/prisma.mock.js")).prismaMock }));

const future = new Date(Date.now() + 86_400_000);
const event = { status: "published", is_published: true, end_at: future, sales_start_at: null, sales_end_at: null };
const ticket = (sold: number, quota = 10) => ({
  id: 5n, event_id: 3n, wave: 1, price: 100000, quota, sold, max_purchase: 5,
  status: "active", sale_start_at: null, sale_end_at: null, event,
});

beforeEach(() => {
  prismaMock.$transaction.mockImplementation(((fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock)) as never);
  prismaMock.orders.findMany.mockResolvedValue([] as never); // tidak ada order kadaluarsa
  prismaMock.order_items.aggregate.mockResolvedValue({ _sum: { quantity: 0 } } as never);
});

describe("CartRepository.removeItem", () => {
  it("runs Serializable and only deletes seat holds that still belong to the cart", async () => {
    prismaMock.carts.findUnique.mockResolvedValue({ id: 1n } as never);
    prismaMock.seat_reservations.findMany.mockResolvedValue([{ seat_id: 31n }] as never);
    prismaMock.cart_items.deleteMany.mockResolvedValue({ count: 1 } as never);

    await expect(new CartRepository(cartRules).removeItem(1n, 5n)).resolves.toBe(true);
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(prismaMock.seat_reservations.deleteMany).toHaveBeenCalledWith({ where: { cart_id: 1n, seat_id: { in: [31n] } } });
  });
});

describe("CartRepository.upsertItem quota guard", () => {
  const arrange = (sold: number, reservedByOthers: number) => {
    prismaMock.ticket_types.findUnique.mockResolvedValue(ticket(sold) as never);
    prismaMock.ticket_types.findMany.mockResolvedValue([] as never); // gelombang pertama
    prismaMock.carts.upsert.mockResolvedValue({ id: 1n } as never);
    prismaMock.ticket_locks.aggregate.mockResolvedValue({ _sum: { quantity: reservedByOthers } } as never);
  };

  it("rejects a reservation when sold + other carts' locks + quantity exceed the quota", async () => {
    arrange(8, 2);

    await expect(new CartRepository(cartRules).upsertItem(1n, 5n, 1)).resolves.toEqual({ reason: "sold_out", expiredOrders: [] });
    expect(prismaMock.ticket_locks.aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ NOT: { cart_id: 1n } }) }));
    expect(prismaMock.ticket_locks.upsert).not.toHaveBeenCalled();
  });

  it("rejects seated ticket types so they can only be reserved through the seat map", async () => {
    arrange(0, 0);
    prismaMock.seats.count.mockResolvedValue(3 as never);

    await expect(new CartRepository(cartRules).upsertItem(1n, 5n, 1)).resolves.toEqual({ reason: "seated", expiredOrders: [] });
    expect(prismaMock.cart_items.upsert).not.toHaveBeenCalled();
    prismaMock.seats.count.mockResolvedValue(0 as never);
  });

  it("reserves the last seat exactly at the quota", async () => {
    arrange(8, 1);

    const result = await new CartRepository(cartRules).upsertItem(1n, 5n, 1);

    expect(result.reason).toBe("ok");
    expect(prismaMock.cart_items.upsert).toHaveBeenCalled();
    expect(prismaMock.ticket_locks.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ ticket_type_id: 5n, quantity: 1 }) }));
  });
});

describe("CartRepository.checkout", () => {
  const arrangeCart = (sold: number) => {
    prismaMock.carts.findUnique.mockResolvedValue({
      id: 1n,
      items: [{ ticket_type_id: 5n, quantity: 2, ticketType: ticket(sold) }],
      locks: [{ ticket_type_id: 5n, quantity: 2, expires_at: future }],
      seatReservations: [],
    } as never);
    prismaMock.ticket_types.findUnique.mockResolvedValue(ticket(sold) as never);
    prismaMock.orders.create.mockResolvedValue({ id: 9n, order_number: "ORD-9", status: "pending" } as never);
  };

  it("creates the order, increments sold, and clears the cart", async () => {
    arrangeCart(3);

    const result = await new CartRepository(cartRules).checkout(1n);

    expect(result.reason).toBe("ok");
    expect(prismaMock.ticket_types.update).toHaveBeenCalledWith({ where: { id: 5n }, data: { sold: { increment: 2 } } });
    expect(prismaMock.cart_items.deleteMany).toHaveBeenCalledWith({ where: { cart_id: 1n } });
    expect(prismaMock.ticket_locks.deleteMany).toHaveBeenCalledWith({ where: { cart_id: 1n } });
    expect(prismaMock.notifications.create).toHaveBeenCalledWith({
      data: {
        user_id: 1n,
        title: "Pesanan dibuat",
        message: "Pesanan ORD-9 menunggu pembayaran. Selesaikan pembayaran sebelum batas waktunya.",
        type: "order",
        reference_type: "order",
        reference_id: 9n,
      },
    });
  });

  it("refuses to oversell when stock was taken after the reservation", async () => {
    arrangeCart(9);

    await expect(new CartRepository(cartRules).checkout(1n)).resolves.toEqual({ reason: "unavailable", expiredOrders: [] });
    expect(prismaMock.orders.create).not.toHaveBeenCalled();
    expect(prismaMock.ticket_types.update).not.toHaveBeenCalled();
  });

  it("rejects checkout when the reservation lock expired", async () => {
    arrangeCart(3);
    prismaMock.carts.findUnique.mockResolvedValue({
      id: 1n,
      items: [{ ticket_type_id: 5n, quantity: 2, ticketType: ticket(3) }],
      locks: [],
      seatReservations: [],
    } as never);

    await expect(new CartRepository(cartRules).checkout(1n)).resolves.toEqual({ reason: "lock_expired", expiredOrders: [] });
    expect(prismaMock.orders.create).not.toHaveBeenCalled();
  });
});
