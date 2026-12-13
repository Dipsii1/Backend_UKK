import { OrderRepository } from "./order.repository.js";
import type { MyOrder, MyOrderListResult } from "./order.types.js";

type OrderRecord = Awaited<ReturnType<OrderRepository["findByUser"]>>["data"][number];

const toNumber = (value: { toString(): string }) => Number(value.toString());

const toMyOrder = (order: OrderRecord): MyOrder => {
  const payment = order.payments[0];
  return {
    id: order.id,
    order_number: order.order_number,
    status: order.status,
    subtotal: toNumber(order.subtotal),
    discount: toNumber(order.discount),
    service_fee: toNumber(order.service_fee),
    total: toNumber(order.total),
    expired_at: order.expired_at,
    created_at: order.created_at,
    items: order.orderItems.map((item) => ({
      quantity: item.quantity,
      price: toNumber(item.price),
      subtotal: toNumber(item.subtotal),
      ticket_type: { id: item.ticketType.id, name: item.ticketType.name },
      event: item.ticketType.event,
    })),
    // Transaksi dianggap ada di Midtrans hanya bila provider_transaction_id terisi.
    payment: payment?.provider_transaction_id
      ? {
          method: payment.payment_method,
          status: payment.status,
          va_number: payment.va_number,
          qr_url: payment.qr_url,
          deeplink_url: payment.deeplink_url,
        }
      : null,
  };
};

export class OrderService {
  constructor(private readonly orderRepo: OrderRepository = new OrderRepository()) {}

  async getMyOrders(userId: bigint, page: number, limit: number): Promise<MyOrderListResult> {
    const result = await this.orderRepo.findByUser(userId, page, limit);
    return {
      data: result.data.map(toMyOrder),
      total: result.total,
      page,
      limit,
      totalPages: Math.ceil(result.total / limit),
    };
  }
}
