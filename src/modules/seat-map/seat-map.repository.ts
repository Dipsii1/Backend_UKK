import { organizerAccess } from "../../utils/organizer-access.js";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { toNumber } from "../../utils/currency.js";
import { lockTicketType, purchasedQuantity, runSerializable } from "../cart/cart.repository.js";
import type { CartRules } from "../cart/cart.types.js";
import type { SeatMapInput, SeatMapViewport } from "./seat-map.types.js";

// Lepas hold kursi yang kadaluarsa sekaligus kurangi jumlahnya di cart_items dan ticket_locks,
// agar isi keranjang selalu sama dengan kursi yang masih ditahan.
async function releaseExpiredHolds(tx: Prisma.TransactionClient, now: Date) {
  const expired = await tx.seat_reservations.findMany({
    where: { expires_at: { lte: now }, order_id: null },
    select: { seat_id: true, cart_id: true, seat: { select: { seat_map_id: true, ticket_type_id: true } } },
  });
  if (!expired.length) return expired;

  const seatIds = expired.map((item) => item.seat_id);
  await tx.seats.updateMany({ where: { id: { in: seatIds }, status: "held" }, data: { status: "available" } });
  await tx.seat_reservations.deleteMany({ where: { seat_id: { in: seatIds } } });

  const released = new Map<string, { cart_id: bigint; ticket_type_id: bigint; quantity: number }>();
  for (const item of expired) {
    if (item.cart_id === null || item.seat.ticket_type_id === null) continue;
    const key = `${item.cart_id}:${item.seat.ticket_type_id}`;
    const row = released.get(key) ?? { cart_id: item.cart_id, ticket_type_id: item.seat.ticket_type_id, quantity: 0 };
    row.quantity += 1;
    released.set(key, row);
  }
  for (const { cart_id, ticket_type_id, quantity } of released.values()) {
    const item = await tx.cart_items.findUnique({ where: { cart_id_ticket_type_id: { cart_id, ticket_type_id } } });
    if (item && item.quantity > quantity) {
      const remaining = item.quantity - quantity;
      await tx.cart_items.update({ where: { id: item.id }, data: { quantity: remaining, subtotal: toNumber(item.unit_price) * remaining } });
    } else if (item) {
      await tx.cart_items.delete({ where: { id: item.id } });
    }
    await tx.ticket_locks.updateMany({ where: { cart_id, ticket_type_id }, data: { quantity: { decrement: quantity } } });
    await tx.ticket_locks.deleteMany({ where: { cart_id, ticket_type_id, quantity: { lte: 0 } } });
  }
  return expired;
}

export class SeatMapRepository {
  constructor(private readonly rules: Pick<CartRules, "isSellable" | "isWaveOpen">) {}

  async expireStaleReservations() {
    return runSerializable((tx) => releaseExpiredHolds(tx, new Date()));
  }

  async findOrganizerMap(eventId: bigint, userId: bigint) {
    return prisma.seat_maps.findFirst({
      where: {
        event_id: eventId,
        event: { organizer: organizerAccess(userId) },
      },
      include: {
        sections: {
          orderBy: { sort_order: "asc" },
        },
        seats: {
          orderBy: [{ y: "asc" }, { x: "asc" }],
        },
      },
    });
  }

  async findPublicMap(eventId: bigint, viewport: SeatMapViewport) {
    const seatWhere: Prisma.seatsWhereInput = {};
    if (viewport?.width !== undefined && viewport.height !== undefined) {
      // Kursi yang sebagian masuk layar ikut dikirim: batas kiri/atas dikurangi lebar default kursi (32).
      seatWhere.AND = [
        { x: { gte: viewport.x! - 32, lte: viewport.x! + viewport.width } },
        { y: { gte: viewport.y! - 32, lte: viewport.y! + viewport.height } },
      ];
    }
    return prisma.seat_maps.findFirst({
      where: {
        event_id: eventId,
        event: {
          status: "published",
          is_published: true,
        },
      },
      select: {
        id: true,
        event_id: true,
        width: true,
        height: true,
        shapes: true,
        version: true,
        sections: {
          orderBy: { sort_order: "asc" },
        },
        seats: {
          where: seatWhere,
          orderBy: [{ y: "asc" }, { x: "asc" }],
          select: {
            id: true,
            public_id: true,
            section_id: true,
            ticket_type_id: true,
            label: true,
            row_label: true,
            seat_number: true,
            x: true,
            y: true,
            width: true,
            height: true,
            status: true,
          },
        },
      },
    });
  }

  async replace(eventId: bigint, userId: bigint, data: SeatMapInput) {
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const event = await tx.events.findFirst({
        where: {
          id: eventId,
          organizer: {
            ...organizerAccess(userId),
            status: "verified",
          },
        },
        select: { status: true },
      });
      if (!event) return { reason: "not_found" as const };
      if (!["draft", "rejected"].includes(event.status)) return { reason: "locked" as const };
      const ticketTypeIds = [
        ...new Set(
          [...(data.sections ?? []), ...(data.seats ?? [])]
            .map((item) => item.ticket_type_id)
            .filter((id): id is bigint => id !== undefined),
        ),
      ];
      if (ticketTypeIds.length) {
        const count = await tx.ticket_types.count({
          where: {
            id: { in: ticketTypeIds },
            event_id: eventId,
          },
        });
        if (count !== ticketTypeIds.length) return { reason: "ticket_mismatch" as const };
      }
      // id berurutan agar klien punya key stabil per elemen.
      const shapes = (data.shapes ?? []).map((shape, index) => ({ id: String(index + 1), ...shape }));
      const map = await tx.seat_maps.upsert({
        where: { event_id: eventId },
        create: {
          event_id: eventId,
          width: data.width,
          height: data.height,
          shapes,
        },
        update: {
          width: data.width,
          height: data.height,
          shapes,
          version: { increment: 1 },
        },
      });
      const used = await tx.seat_reservations.count({
        where: {
          seat: { seat_map_id: map.id },
          order_id: { not: null },
        },
      });
      if (used) return { reason: "used" as const };
      await tx.seats.deleteMany({ where: { seat_map_id: map.id } });
      await tx.seat_sections.deleteMany({ where: { seat_map_id: map.id } });
      const sections = await Promise.all(
        (data.sections ?? []).map((section) =>
          tx.seat_sections.create({
            data: {
              seat_map_id: map.id,
              label: section.label,
              ticket_type_id: section.ticket_type_id,
              x: section.x,
              y: section.y,
              width: section.width,
              height: section.height,
              shape: section.shape ?? "rect",
              rotation: section.rotation ?? 0,
              sort_order: section.sort_order ?? 0,
            },
          }),
        ),
      );
      const sectionIds = new Map(sections.map((section) => [section.label, section.id]));
      if (data.seats && data.seats.length > 0) {
        await tx.seats.createMany({
          data: data.seats.map((seat) => ({
            seat_map_id: map.id,
            section_id: seat.section_label ? sectionIds.get(seat.section_label) : undefined,
            ticket_type_id: seat.ticket_type_id,
            label: seat.label,
            row_label: seat.row_label,
            seat_number: seat.seat_number,
            x: seat.x,
            y: seat.y,
            width: seat.width ?? 32,
            height: seat.height ?? 32,
            status: seat.status ?? "available",
          })),
        });
      }
      const savedMap = await tx.seat_maps.findUnique({
        where: { id: map.id },
        include: {
          sections: {
            orderBy: { sort_order: "asc" },
          },
          seats: {
            orderBy: [{ y: "asc" }, { x: "asc" }],
          },
        },
      });
      return { reason: "ok" as const, map: savedMap ?? map };
    });
  }

  async reserve(mapId: bigint, userId: bigint, seatIds: bigint[]) {
    return runSerializable(async (tx: Prisma.TransactionClient) => {
      const now = new Date();
      await releaseExpiredHolds(tx, now);
      const findSeats = () =>
        tx.seats.findMany({
          where: {
            id: { in: seatIds },
            seat_map_id: mapId,
          },
          select: {
            id: true,
            status: true,
            ticket_type_id: true,
          },
        });
      // Urutan lock sama dengan cart dan pembayaran (ticket_types lalu baris lain) agar tidak deadlock.
      const ticketTypeIds = [...new Set((await findSeats()).flatMap((seat) => (seat.ticket_type_id ? [seat.ticket_type_id] : [])))].sort((a, b) => Number(a - b));
      for (const ticketTypeId of ticketTypeIds) await lockTicketType(tx, ticketTypeId);
      await tx.$queryRaw(
        Prisma.sql`SELECT "id" FROM "seats" WHERE "id" IN (${Prisma.join(seatIds)}) AND "seat_map_id" = ${mapId} FOR UPDATE`,
      );
      const seats = await findSeats();
      if (seats.length !== seatIds.length) return { reason: "not_found" as const };
      if (seats.some((seat) => seat.status !== "available" || !seat.ticket_type_id)) return { reason: "unavailable" as const };

      const quantities = new Map<bigint, number>();
      for (const seat of seats) {
        const ticketTypeId = seat.ticket_type_id!;
        quantities.set(ticketTypeId, (quantities.get(ticketTypeId) ?? 0) + 1);
      }
      const ticketTypes = await tx.ticket_types.findMany({
        where: { id: { in: [...quantities.keys()] } },
        select: {
          id: true,
          event_id: true,
          wave: true,
          price: true,
          quota: true,
          sold: true,
          status: true,
          max_purchase: true,
          sale_start_at: true,
          sale_end_at: true,
          event: { select: { status: true, is_published: true, sales_start_at: true, sales_end_at: true, end_at: true } },
        },
      });
      if (ticketTypes.some((ticketType) => !this.rules.isSellable(ticketType, now))) return { reason: "unavailable" as const };
      // Aturan kuota dan gelombang sama dengan PUT /cart/items: stok terjual + hold aktif semua keranjang tidak boleh melewati kuota.
      for (const ticketType of ticketTypes) {
        const previousWaves = await tx.ticket_types.findMany({
          where: { event_id: ticketType.event_id, wave: { lt: ticketType.wave } },
          select: { status: true, quota: true, sold: true, sale_end_at: true },
        });
        if (!this.rules.isWaveOpen(previousWaves, now)) return { reason: "wave_locked" as const };
        const reserved = await tx.ticket_locks.aggregate({
          where: { ticket_type_id: ticketType.id, expires_at: { gt: now } },
          _sum: { quantity: true },
        });
        if (ticketType.sold + (reserved._sum.quantity ?? 0) + quantities.get(ticketType.id)! > ticketType.quota) {
          return { reason: "sold_out" as const };
        }
      }
      // Batas per pembeli = tiket di order pending/paid + kursi yang masih ditahan + kursi baru.
      for (const ticketType of ticketTypes) {
        const held = await tx.seat_reservations.count({ where: { user_id: userId, order_id: null, seat: { ticket_type_id: ticketType.id } } });
        const purchased = await purchasedQuantity(tx, userId, ticketType.id);
        if (purchased + held + quantities.get(ticketType.id)! > ticketType.max_purchase) {
          return { reason: "max_purchase" as const, maxPurchase: ticketType.max_purchase };
        }
      }

      const cart = await tx.carts.upsert({
        where: { user_id: userId },
        create: { user_id: userId },
        update: {},
      });
      const expiresAt = new Date(now.getTime() + 5 * 60_000);
      await tx.seat_reservations.createMany({
        data: seats.map((seat) => ({
          seat_id: seat.id,
          cart_id: cart.id,
          user_id: userId,
          expires_at: expiresAt,
        })),
      });
      await tx.seats.updateMany({
        where: { id: { in: seatIds } },
        data: { status: "held" },
      });
      for (const ticketType of ticketTypes) {
        const quantity = quantities.get(ticketType.id)!;
        const price = toNumber(ticketType.price);
        await tx.cart_items.upsert({
          where: {
            cart_id_ticket_type_id: {
              cart_id: cart.id,
              ticket_type_id: ticketType.id,
            },
          },
          create: {
            cart_id: cart.id,
            ticket_type_id: ticketType.id,
            quantity,
            unit_price: price,
            subtotal: price * quantity,
          },
          update: {
            quantity: { increment: quantity },
            subtotal: { increment: price * quantity },
          },
        });
        await tx.ticket_locks.upsert({
          where: {
            cart_id_ticket_type_id: {
              cart_id: cart.id,
              ticket_type_id: ticketType.id,
            },
          },
          create: {
            cart_id: cart.id,
            ticket_type_id: ticketType.id,
            quantity,
            expires_at: expiresAt,
          },
          update: {
            quantity: { increment: quantity },
            expires_at: expiresAt,
          },
        });
      }
      return { reason: "ok" as const, expiresAt, seats };
    });
  }
}
