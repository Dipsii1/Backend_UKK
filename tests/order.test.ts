import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "./helpers/prisma.mock.js";
import { OrderRepository } from "../src/modules/order/order.repository.js";
import { OrderService } from "../src/modules/order/order.service.js";

vi.mock("../src/lib/prisma.js", async () => ({ prisma: (await import("./helpers/prisma.mock.js")).prismaMock }));

const event = { id: 4n, title: "Festival", start_at: new Date(), banner: null, thumbnail: null, venue: { name: "GBK" } };
const record = (payment: object | null) => ({
  id: 9n,
  order_number: "ORD-9",
  status: "pending",
  subtotal: { toString: () => "900000.00" },
  discount: { toString: () => "0.00" },
  service_fee: { toString: () => "2500.00" },
  total: { toString: () => "902500.00" },
  expired_at: null,
  created_at: new Date(),
  orderItems: [
    { quantity: 1, price: { toString: () => "900000.00" }, subtotal: { toString: () => "900000.00" }, ticketType: { id: 5n, name: "VIP", event } },
  ],
  payments: payment ? [payment] : [],
});

describe("Buyer order history", () => {
  it("only queries orders owned by the buyer, newest first", async () => {
    prismaMock.$transaction.mockResolvedValue([[], 0] as never);

    await new OrderRepository().findByUser(1n, 2, 5);

    expect(prismaMock.orders.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user_id: 1n }, skip: 5, take: 5, orderBy: { created_at: "desc" } }),
    );
    expect(prismaMock.orders.count).toHaveBeenCalledWith({ where: { user_id: 1n } });
  });

  it("maps money to numbers and flattens items with their event", async () => {
    const repository = { findByUser: vi.fn().mockResolvedValue({ data: [record(null)], total: 11 }) };

    const result = await new OrderService(repository as never).getMyOrders(1n, 1, 10);

    expect(result).toMatchObject({ total: 11, totalPages: 2 });
    expect(result.data[0]).toMatchObject({
      total: 902500,
      service_fee: 2500,
      items: [{ quantity: 1, price: 900000, ticket_type: { id: 5n, name: "VIP" }, event: { title: "Festival" } }],
      payment: null,
    });
  });

  it("exposes payment instructions only once Midtrans has created the transaction", async () => {
    const charged = { payment_method: "bca_va", provider_transaction_id: "mid-1", status: "pending", va_number: "123", qr_url: null, deeplink_url: null };
    const reserved = { ...charged, provider_transaction_id: null };
    const repository = { findByUser: vi.fn().mockResolvedValue({ data: [record(charged), record(reserved)], total: 2 }) };

    const { data } = await new OrderService(repository as never).getMyOrders(1n, 1, 10);

    expect(data[0].payment).toEqual({ method: "bca_va", status: "pending", va_number: "123", qr_url: null, deeplink_url: null });
    expect(data[0].payment).not.toHaveProperty("provider_transaction_id");
    expect(data[1].payment).toBeNull();
  });
});
