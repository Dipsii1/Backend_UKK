import { prisma } from "../../lib/prisma.js";

export class OrderRepository {
  private orderSelect = {
    id: true,
    order_number: true,
    status: true,
    subtotal: true,
    discount: true,
    service_fee: true,
    total: true,
    expired_at: true,
    created_at: true,
    orderItems: {
      select: {
        quantity: true,
        price: true,
        subtotal: true,
        ticketType: {
          select: {
            id: true,
            name: true,
            event: {
              select: {
                id: true,
                title: true,
                start_at: true,
                banner: true,
                thumbnail: true,
                venue: { select: { name: true } },
              },
            },
          },
        },
      },
    },
    payments: {
      orderBy: { created_at: "desc" },
      take: 1,
      select: {
        payment_method: true,
        provider_transaction_id: true,
        status: true,
        va_number: true,
        qr_url: true,
        deeplink_url: true,
      },
    },
  } as const;

  // Order hanya terlihat oleh pemiliknya (cegah IDOR).
  async findByUser(userId: bigint, page: number, limit: number) {
    const where = { user_id: userId };
    const [data, total] = await prisma.$transaction([
      prisma.orders.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { created_at: "desc" },
        select: this.orderSelect,
      }),
      prisma.orders.count({ where }),
    ]);
    return { data, total };
  }
}
