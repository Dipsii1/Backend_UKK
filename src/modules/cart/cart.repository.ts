import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { CartRules, VoucherSnapshot } from "./cart.types.js";
import { toNumber } from "../../utils/currency.js";
import { getOrderNotificationCopy } from "../notification/notification.copy.js";

const MAX_SERIALIZATION_RETRIES = 3;
// Order yang sudah punya transaksi Midtrans diberi waktu tambahan agar job sinkron Midtrans sempat mencatat pembayaran
// yang dilakukan menjelang kadaluarsa sebelum stoknya dilepas.
const SNAP_GRACE_MS = 5 * 60_000;

// Transaksi Serializable bisa gagal (P2034) saat bentrok; ulangi beberapa kali sebelum menyerah.
export async function runSerializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
      if (!retryable || attempt >= MAX_SERIALIZATION_RETRIES) throw error;
    }
  }
}

export async function lockTicketType(tx: Prisma.TransactionClient, ticketTypeId: bigint): Promise<void> {
  await tx.$queryRaw(
    Prisma.sql`SELECT "id" FROM "ticket_types" WHERE "id" = ${ticketTypeId} FOR UPDATE`,
  );
}

// Unit tiket milik user di order pending + paid; dipakai untuk batas max_purchase.
export async function purchasedQuantity(tx: Prisma.TransactionClient, userId: bigint, ticketTypeId: bigint): Promise<number> {
  const result = await tx.order_items.aggregate({
    where: {
      ticket_type_id: ticketTypeId,
      order: { user_id: userId, status: { in: ["pending", "paid"] } },
    },
    _sum: { quantity: true },
  });
  return result._sum.quantity ?? 0;
}

type ReleasableOrder = { id: bigint; user_id: bigint; orderItems: { ticket_type_id: bigint; quantity: number }[] };

// Pindahkan order pending ke status final dan kembalikan stok + voucher. Pemanggil wajib sudah me-lock ticket_types.
export async function releasePendingOrder(
  tx: Prisma.TransactionClient,
  order: ReleasableOrder,
  status: "expired" | "cancelled",
  where: Prisma.ordersWhereInput = {},
): Promise<boolean> {
  const updated = await tx.orders.updateMany({
    where: { ...where, id: order.id, status: "pending" },
    data: { status },
  });
  if (updated.count === 0) return false;

  for (const item of order.orderItems) {
    await tx.ticket_types.update({
      where: { id: item.ticket_type_id },
      data: { sold: { decrement: item.quantity } },
    });
  }

  // Voucher dari order yang batal/kadaluarsa dikembalikan agar bisa dipakai lagi.
  await tx.voucher_usages.deleteMany({ where: { order_id: order.id } });
  const reservedSeats = await tx.seat_reservations.findMany({ where: { order_id: order.id }, select: { seat_id: true } });
  if (reservedSeats.length) {
    await tx.seats.updateMany({ where: { id: { in: reservedSeats.map((seat) => seat.seat_id) }, status: "held" }, data: { status: "available" } });
    await tx.seat_reservations.deleteMany({ where: { order_id: order.id } });
  }

  await tx.audit_logs.create({
    data: {
      user_id: order.user_id,
      action: "update",
      table_name: "orders",
      record_id: order.id,
      old_data: { status: "pending" },
      new_data: { status },
    },
  });
  return true;
}

export class CartRepository {
  constructor(private readonly rules: CartRules) {}

  private async getOrCreateCart(tx: Prisma.TransactionClient, userId: bigint) {
    return tx.carts.upsert({
      where: { user_id: userId },
      create: { user_id: userId },
      update: {},
    });
  }

  private async expirePendingOrders(tx: Prisma.TransactionClient, now: Date) {
    const expiredOrders = await tx.orders.findMany({
      where: {
        status: "pending",
        OR: [
          { expired_at: { lte: new Date(now.getTime() - SNAP_GRACE_MS) } },
          { expired_at: { lte: now }, payments: { none: { provider_transaction_id: { not: null } } } },
        ],
      },
      include: { orderItems: { select: { ticket_type_id: true, quantity: true } } },
    });
    const ticketTypeIds = [
      ...new Set(expiredOrders.flatMap((order) => order.orderItems.map((item) => item.ticket_type_id))),
    ].sort((a, b) => Number(a - b));

    for (const ticketTypeId of ticketTypeIds) {
      await lockTicketType(tx, ticketTypeId);
    }

    const notifications: { userId: bigint; orderId: bigint; orderNumber: string }[] = [];
    for (const order of expiredOrders) {
      const released = await releasePendingOrder(tx, order, "expired", { expired_at: { lte: now } });
      if (!released) continue;
      const copy = getOrderNotificationCopy("expired", order.order_number);
      await tx.notifications.create({
        data: {
          user_id: order.user_id,
          title: copy.title,
          message: copy.message,
          type: copy.type,
          reference_type: "order",
          reference_id: order.id,
        },
      });
      notifications.push({ userId: order.user_id, orderId: order.id, orderNumber: order.order_number });
    }
    return notifications;
  }

  // Dipanggil job berkala agar stok order yang tidak dibayar kembali walau tidak ada aktivitas cart.
  async expireStaleOrders() {
    return runSerializable((tx) => this.expirePendingOrders(tx, new Date()));
  }

  async getCart(userId: bigint) {
    const now = new Date();
    return prisma.carts.findUnique({
      where: { user_id: userId },
      include: {
        items: {
          include: {
            ticketType: {
              include: {
                event: {
                  select: {
                    id: true,
                    title: true,
                    status: true,
                    is_published: true,
                  },
                },
              },
            },
          },
          orderBy: { created_at: "asc" },
        },
        locks: {
          where: { expires_at: { gt: now } },
          select: { ticket_type_id: true, expires_at: true },
        },
      },
    });
  }

  async upsertItem(userId: bigint, ticketTypeId: bigint, quantity: number) {
    return runSerializable(async (tx) => {
      const now = new Date();
      const expiredOrders = await this.expirePendingOrders(tx, now);
      const withExpired = <T extends { reason: string }>(result: T) => ({ ...result, expiredOrders });
      await tx.ticket_locks.deleteMany({ where: { expires_at: { lte: now } } });
      await lockTicketType(tx, ticketTypeId);

      const ticket = await tx.ticket_types.findUnique({
        where: { id: ticketTypeId },
        include: { event: true },
      });

      if (!ticket) return withExpired({ reason: "not_found" as const });
      if (!this.rules.isSellable(ticket, now)) return withExpired({ reason: "unavailable" as const });
      // Tiket berkursi hanya lewat POST /seat-maps/:id/reservations agar kuota selalu terikat kursi.
      if ((await tx.seats.count({ where: { ticket_type_id: ticketTypeId } })) > 0) return withExpired({ reason: "seated" as const });

      const previousWaves = await tx.ticket_types.findMany({
        where: {
          event_id: ticket.event_id,
          wave: { lt: ticket.wave },
        },
        select: { status: true, quota: true, sold: true, sale_end_at: true },
      });
      if (!this.rules.isWaveOpen(previousWaves, now)) return withExpired({ reason: "wave_locked" as const });

      const purchased = await purchasedQuantity(tx, userId, ticketTypeId);
      if (purchased + quantity > ticket.max_purchase) {
        return withExpired({ reason: "max_purchase" as const, maxPurchase: ticket.max_purchase });
      }

      const cart = await this.getOrCreateCart(tx, userId);
      const reserved = await tx.ticket_locks.aggregate({
        where: {
          ticket_type_id: ticketTypeId,
          expires_at: { gt: now },
          NOT: { cart_id: cart.id },
        },
        _sum: { quantity: true },
      });

      if (ticket.sold + (reserved._sum.quantity ?? 0) + quantity > ticket.quota) {
        return withExpired({ reason: "sold_out" as const });
      }

      const unitPrice = toNumber(ticket.price);
      const { subtotal } = this.rules.calculateTotals([{ price: unitPrice, quantity }], null);
      await tx.cart_items.upsert({
        where: {
          cart_id_ticket_type_id: {
            cart_id: cart.id,
            ticket_type_id: ticketTypeId,
          },
        },
        create: {
          cart_id: cart.id,
          ticket_type_id: ticketTypeId,
          quantity,
          unit_price: unitPrice,
          subtotal,
        },
        update: { quantity, unit_price: unitPrice, subtotal },
      });

      const expiresAt = new Date(now.getTime() + this.rules.lockMinutes * 60_000);
      await tx.ticket_locks.upsert({
        where: {
          cart_id_ticket_type_id: {
            cart_id: cart.id,
            ticket_type_id: ticketTypeId,
          },
        },
        create: {
          cart_id: cart.id,
          ticket_type_id: ticketTypeId,
          quantity,
          expires_at: expiresAt,
        },
        update: { quantity, expires_at: expiresAt },
      });
      return withExpired({ reason: "ok" as const, expiresAt });
    });
  }

  // Serializable + filter cart_id: checkout paralel yang sudah memindahkan kursi ke order tidak boleh ikut terlepas.
  async removeItem(userId: bigint, ticketTypeId: bigint) {
    return runSerializable(async (tx) => {
      const cart = await tx.carts.findUnique({ where: { user_id: userId } });
      if (!cart) return false;
      const reservedSeats = await tx.seat_reservations.findMany({
        where: { cart_id: cart.id, seat: { ticket_type_id: ticketTypeId } },
        select: { seat_id: true },
      });
      if (reservedSeats.length) {
        await tx.seats.updateMany({ where: { id: { in: reservedSeats.map((seat) => seat.seat_id) }, status: "held" }, data: { status: "available" } });
        await tx.seat_reservations.deleteMany({ where: { cart_id: cart.id, seat_id: { in: reservedSeats.map((seat) => seat.seat_id) } } });
      }
      const deleted = await tx.cart_items.deleteMany({ where: { cart_id: cart.id, ticket_type_id: ticketTypeId } });
      await tx.ticket_locks.deleteMany({ where: { cart_id: cart.id, ticket_type_id: ticketTypeId } });
      return deleted.count > 0;
    });
  }

  async checkout(userId: bigint, voucherCode?: string) {
    return runSerializable(async (tx) => {
      const now = new Date();
      const expiredOrders = await this.expirePendingOrders(tx, now);
      const withExpired = <T extends { reason: string }>(result: T) => ({ ...result, expiredOrders });
      await tx.ticket_locks.deleteMany({ where: { expires_at: { lte: now } } });
      const cart = await tx.carts.findUnique({
        where: { user_id: userId },
        include: {
          items: {
            include: {
              ticketType: { include: { event: true } },
            },
          },
          locks: true,
          seatReservations: { include: { seat: { select: { ticket_type_id: true, status: true } } } },
        },
      });

      if (!cart || cart.items.length === 0) return withExpired({ reason: "empty" as const });

      if (cart.seatReservations.some((reservation) => reservation.expires_at === null || reservation.expires_at <= now || reservation.seat.status !== "held")) {
        return withExpired({ reason: "lock_expired" as const });
      }

      const activeLocks = new Map(
        cart.locks
          .filter((lock) => lock.expires_at > now)
          .map((lock) => [lock.ticket_type_id.toString(), lock]),
      );
      const items = [...cart.items].sort((a, b) => Number(a.ticket_type_id - b.ticket_type_id));

      for (const item of items) {
        await lockTicketType(tx, item.ticket_type_id);

        const lock = activeLocks.get(item.ticket_type_id.toString());
        if (!lock || lock.quantity !== item.quantity) {
          return withExpired({ reason: "lock_expired" as const });
        }

        const ticket = await tx.ticket_types.findUnique({
          where: { id: item.ticket_type_id },
          include: { event: true },
        });
        if (!ticket || !this.rules.isSellable(ticket, now) || ticket.sold + item.quantity > ticket.quota) {
          return withExpired({ reason: "unavailable" as const });
        }

        const purchased = await purchasedQuantity(tx, userId, item.ticket_type_id);
        if (purchased + item.quantity > ticket.max_purchase) {
          return withExpired({ reason: "max_purchase" as const, maxPurchase: ticket.max_purchase });
        }
      }

      let voucher: (VoucherSnapshot & { id: bigint }) | null = null;

      if (voucherCode) {
        await tx.$queryRaw(
          Prisma.sql`SELECT "id" FROM "vouchers" WHERE "code" = ${voucherCode} FOR UPDATE`,
        );

        const found = await tx.vouchers.findUnique({ where: { code: voucherCode } });
        if (!found) return withExpired({ reason: "invalid_voucher" as const });
        // Voucher organizer hanya berlaku bila semua tiket di keranjang dari event (dan kelas tiket) voucher itu.
        if (found.event_id !== null && items.some((item) => item.ticketType.event_id !== found.event_id)) {
          return withExpired({ reason: "invalid_voucher" as const });
        }
        if (found.ticket_type_id !== null && items.some((item) => item.ticket_type_id !== found.ticket_type_id)) {
          return withExpired({ reason: "invalid_voucher" as const });
        }

        const snapshot = {
          id: found.id,
          discount_type: found.discount_type,
          discount_value: toNumber(found.discount_value),
          max_discount: found.max_discount === null ? null : toNumber(found.max_discount),
          quota: found.quota,
          is_active: found.is_active,
          start_at: found.start_at,
          end_at: found.end_at,
        };
        const [total, byUser] = await Promise.all([
          tx.voucher_usages.count({ where: { voucher_id: found.id } }),
          tx.voucher_usages.count({ where: { voucher_id: found.id, user_id: userId } }),
        ]);

        if (!this.rules.isVoucherUsable(snapshot, { total, byUser }, now)) {
          return withExpired({ reason: "invalid_voucher" as const });
        }

        voucher = snapshot;
      }

      const totals = this.rules.calculateTotals(
        items.map((item) => ({ price: toNumber(item.ticketType.price), quantity: item.quantity })),
        voucher,
      );

      const order = await tx.orders.create({
        data: {
          user_id: userId,
          order_number: `ORD-${randomUUID()}`,
          ...totals,
          expired_at: new Date(now.getTime() + this.rules.lockMinutes * 60_000),
          orderItems: {
            create: items.map((item) => {
              const price = toNumber(item.ticketType.price);
              return {
                ticket_type_id: item.ticket_type_id,
                quantity: item.quantity,
                price,
                subtotal: this.rules.calculateTotals([{ price, quantity: item.quantity }], null).subtotal,
              };
            }),
          },
        },
      });

      for (const item of items) {
        await tx.ticket_types.update({
          where: { id: item.ticket_type_id },
          data: { sold: { increment: item.quantity } },
        });
      }

      if (voucher) {
        await tx.voucher_usages.create({
          data: {
            voucher_id: voucher.id,
            user_id: userId,
            order_id: order.id,
          },
        });
      }

      await tx.audit_logs.create({
        data: {
          user_id: userId,
          action: "create",
          table_name: "orders",
          record_id: order.id,
          new_data: { status: order.status, ...totals },
        },
      });

      await tx.seat_reservations.updateMany({
        where: { cart_id: cart.id },
        data: { cart_id: null, order_id: order.id, expires_at: null },
      });

      await tx.cart_items.deleteMany({ where: { cart_id: cart.id } });
      await tx.ticket_locks.deleteMany({ where: { cart_id: cart.id } });
      const copy = getOrderNotificationCopy("created", order.order_number);
      await tx.notifications.create({
        data: {
          user_id: userId,
          title: copy.title,
          message: copy.message,
          type: copy.type,
          reference_type: "order",
          reference_id: order.id,
        },
      });
      return withExpired({ reason: "ok" as const, order });
    });
  }
}
