import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "./helpers/prisma.mock.js";
import { SeatMapRepository } from "../src/modules/seat-map/seat-map.repository.js";
import { cartRules } from "../src/modules/cart/cart.service.js";

vi.mock("../src/lib/prisma.js", async () => ({ prisma: (await import("./helpers/prisma.mock.js")).prismaMock }));

const future = new Date(Date.now() + 86_400_000);
const sellable = {
  id: 5n,
  event_id: 9n,
  wave: 1,
  quota: 10,
  sold: 0,
  price: 100000,
  status: "active",
  max_purchase: 4,
  sale_start_at: null,
  sale_end_at: null,
  event: { status: "published", is_published: true, sales_start_at: null, sales_end_at: null, end_at: future },
};
const expiredHold = (seatId: bigint) => ({ seat_id: seatId, cart_id: 1n, seat: { seat_map_id: 2n, ticket_type_id: 5n } });

beforeEach(() => {
  prismaMock.$transaction.mockImplementation(((fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock)) as never);
  prismaMock.$queryRaw.mockResolvedValue([] as never);
  prismaMock.seat_reservations.findMany.mockResolvedValue([] as never);
  prismaMock.seats.findMany.mockResolvedValue([{ id: 31n, status: "available", ticket_type_id: 5n }] as never);
  // Query gelombang sebelumnya (where.wave) kosong; query tiket yang dipilih mengembalikan tiket yang sedang dijual.
  prismaMock.ticket_types.findMany.mockImplementation(((args: { where: { wave?: unknown } }) => Promise.resolve(args.where.wave ? [] : [sellable])) as never);
  prismaMock.ticket_locks.aggregate.mockResolvedValue({ _sum: { quantity: 0 } } as never);
  prismaMock.seat_reservations.count.mockResolvedValue(0 as never);
  prismaMock.order_items.aggregate.mockResolvedValue({ _sum: { quantity: 0 } } as never);
  prismaMock.carts.upsert.mockResolvedValue({ id: 1n } as never);
});

describe("SeatMapRepository expired holds", () => {
  it("shrinks the cart item and its lock by the number of released seats", async () => {
    prismaMock.seat_reservations.findMany.mockResolvedValue([expiredHold(30n), expiredHold(29n)] as never);
    prismaMock.cart_items.findUnique.mockResolvedValue({ id: 7n, quantity: 3, unit_price: 100000 } as never);

    await new SeatMapRepository(cartRules).expireStaleReservations();

    expect(prismaMock.seats.updateMany).toHaveBeenCalledWith({ where: { id: { in: [30n, 29n] }, status: "held" }, data: { status: "available" } });
    expect(prismaMock.cart_items.update).toHaveBeenCalledWith({ where: { id: 7n }, data: { quantity: 1, subtotal: 100000 } });
    expect(prismaMock.ticket_locks.updateMany).toHaveBeenCalledWith({ where: { cart_id: 1n, ticket_type_id: 5n }, data: { quantity: { decrement: 2 } } });
    expect(prismaMock.ticket_locks.deleteMany).toHaveBeenCalledWith({ where: { cart_id: 1n, ticket_type_id: 5n, quantity: { lte: 0 } } });
  });

  it("drops the old seat from the cart before holding a new one, so quantity equals held seats", async () => {
    prismaMock.seat_reservations.findMany.mockResolvedValue([expiredHold(30n)] as never);
    prismaMock.cart_items.findUnique.mockResolvedValue({ id: 7n, quantity: 1, unit_price: 100000 } as never);

    const result = await new SeatMapRepository(cartRules).reserve(2n, 1n, [31n]);

    expect(result.reason).toBe("ok");
    expect(prismaMock.cart_items.delete).toHaveBeenCalledWith({ where: { id: 7n } });
    expect(prismaMock.cart_items.delete.mock.invocationCallOrder[0]).toBeLessThan(prismaMock.cart_items.upsert.mock.invocationCallOrder[0]);
  });
});

describe("SeatMapRepository.reserve guards", () => {
  it("rejects holds beyond max_purchase counting purchased and already held seats", async () => {
    prismaMock.order_items.aggregate.mockResolvedValue({ _sum: { quantity: 1 } } as never);
    prismaMock.seat_reservations.count.mockResolvedValue(3 as never);

    await expect(new SeatMapRepository(cartRules).reserve(2n, 1n, [31n])).resolves.toEqual({ reason: "max_purchase", maxPurchase: 4 });
    expect(prismaMock.seat_reservations.createMany).not.toHaveBeenCalled();
  });

  it("rejects holds beyond the quota counting sold units and every active hold", async () => {
    prismaMock.ticket_types.findMany.mockImplementation(((args: { where: { wave?: unknown } }) => Promise.resolve(args.where.wave ? [] : [{ ...sellable, quota: 1 }])) as never);
    prismaMock.ticket_locks.aggregate.mockResolvedValue({ _sum: { quantity: 1 } } as never);

    await expect(new SeatMapRepository(cartRules).reserve(2n, 1n, [31n])).resolves.toEqual({ reason: "sold_out" });
    expect(prismaMock.ticket_locks.aggregate).toHaveBeenCalledWith({ where: { ticket_type_id: 5n, expires_at: { gt: expect.any(Date) } }, _sum: { quantity: true } });
    expect(prismaMock.seat_reservations.createMany).not.toHaveBeenCalled();
  });

  it("rejects holds while an earlier wave of the event is still on sale", async () => {
    const wave1 = { status: "active", quota: 10, sold: 3, sale_end_at: null };
    prismaMock.ticket_types.findMany.mockImplementation(((args: { where: { wave?: unknown } }) => Promise.resolve(args.where.wave ? [wave1] : [{ ...sellable, wave: 2 }])) as never);

    await expect(new SeatMapRepository(cartRules).reserve(2n, 1n, [31n])).resolves.toEqual({ reason: "wave_locked" });
    expect(prismaMock.seats.updateMany).not.toHaveBeenCalled();
  });

  it("rejects holds for events that are not on sale", async () => {
    prismaMock.ticket_types.findMany.mockResolvedValue([{ ...sellable, event: { ...sellable.event, status: "draft", is_published: false } }] as never);

    await expect(new SeatMapRepository(cartRules).reserve(2n, 1n, [31n])).resolves.toEqual({ reason: "unavailable" });
    expect(prismaMock.seats.updateMany).not.toHaveBeenCalled();
  });
});
