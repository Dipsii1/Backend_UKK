import { prisma } from "../../lib/prisma.js";
import type { OrganizerStatus, Prisma } from "../../generated/prisma/client.js";
import type { ActivityLogQuery, AuditLogQuery, EventQuery, OrganizerQuery, TransactionLogQuery, UserQuery, VoucherQuery } from "./admin.types.js";

export class AdminRepository {
  async approveEvent(eventId: bigint, adminId: bigint) {
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const event = await tx.events.findUnique({
        where: { id: eventId },
        include: {
          organizer: { select: { status: true, user_id: true } },
          _count: { select: { documents: true } },
        },
      });
      if (!event) return null;

      // Precondition dicek di dalam transaksi agar status tidak berubah di antara cek dan update.
      if (event.status !== "pending_review" || event.organizer.status !== "verified") {
        return { event: null, currentStatus: event.status, organizerStatus: event.organizer.status };
      }

      const updated = await tx.events.update({
        where: { id: eventId },
        data: {
          status: "published",
          is_published: true,
          approved_by: adminId,
          approved_at: new Date(),
          rejected_reason: null,
        },
      });

      await tx.audit_logs.create({
        data: {
          user_id: adminId,
          action: "update",
          table_name: "events",
          record_id: eventId,
          old_data: { status: event.status, is_published: event.is_published },
          new_data: { status: updated.status, is_published: updated.is_published },
        },
      });

      const notification = await tx.notifications.create({
        data: {
          user_id: event.organizer.user_id,
          title: "Event disetujui",
          message: `${updated.title} disetujui admin dan sudah tayang.`,
          type: "event",
          reference_type: "event",
          reference_id: eventId,
        },
      });

      return { event: updated, currentStatus: event.status, organizerStatus: event.organizer.status, notification };
    });
  }

  async rejectEvent(eventId: bigint, adminId: bigint, reason: string) {
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const event = await tx.events.findUnique({ where: { id: eventId }, select: { status: true, organizer: { select: { user_id: true } } } });
      if (!event) return null;
      // Status dicek di dalam transaksi agar tidak bentrok dengan persetujuan bersamaan.
      if (event.status !== "pending_review") return { event: null, currentStatus: event.status };

      const updated = await tx.events.update({
        where: { id: eventId },
        data: { status: "rejected", is_published: false, rejected_reason: reason, approved_by: null, approved_at: null },
      });

      await tx.audit_logs.create({
        data: {
          user_id: adminId,
          action: "update",
          table_name: "events",
          record_id: eventId,
          old_data: { status: event.status },
          new_data: { status: updated.status, rejected_reason: reason },
        },
      });

      const notification = await tx.notifications.create({
        data: {
          user_id: event.organizer.user_id,
          title: "Event ditolak",
          message: `${updated.title} ditolak admin: ${reason}`,
          type: "event",
          reference_type: "event",
          reference_id: eventId,
        },
      });

      return { event: updated, currentStatus: event.status, notification };
    });
  }

  async findOrganizerDocuments(id: bigint) {
    return prisma.organizers.findUnique({
      where: { id },
      select: { id: true, documents: { orderBy: { type: "asc" } } },
    });
  }

  async findEventDocuments(id: bigint) {
    return prisma.events.findUnique({
      where: { id },
      select: { id: true, documents: { orderBy: { type: "asc" } } },
    });
  }

  async findEvents(filters: EventQuery) {
    const { page, limit, status, search } = filters;
    const where: Prisma.eventsWhereInput = {
      ...(status ? { status: status as any } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" } },
              { summary: { contains: search, mode: "insensitive" } },
              { organizer: { company_name: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [data, total] = await prisma.$transaction([
      prisma.events.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { created_at: "desc" },
        include: {
          organizer: { select: { id: true, company_name: true, status: true } },
          category: { select: { id: true, name: true, slug: true } },
          venue: {
            select: {
              id: true,
              name: true,
              address: true,
              city: { select: { id: true, name: true } },
            },
          },
          _count: { select: { documents: true, ticketTypes: true } },
        },
      }),
      prisma.events.count({ where }),
    ]);

    return { data, total };
  }

  async findUsers(filters: UserQuery) {
    const where: Prisma.usersWhereInput = {
      ...(filters.is_active !== undefined ? { is_active: filters.is_active } : {}),
      ...(filters.role ? { role: { name: filters.role } } : {}),
      ...(filters.search
        ? {
            OR: [
              { email: { contains: filters.search, mode: "insensitive" } },
              { userProfiles: { some: { full_name: { contains: filters.search, mode: "insensitive" } } } },
            ],
          }
        : {}),
    };

    const [data, total] = await prisma.$transaction([
      prisma.users.findMany({
        where,
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        orderBy: { created_at: "desc" },
        select: {
          id: true,
          public_id: true,
          email: true,
          email_verified: true,
          is_active: true,
          created_at: true,
          role: { select: { name: true } },
          userProfiles: { select: { full_name: true, phone: true } },
          organizers: { select: { id: true, company_name: true, status: true } },
        },
      }),
      prisma.users.count({ where }),
    ]);

    return { data, total };
  }

  async setUserActive(id: bigint, isActive: boolean, adminId: bigint) {
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const user = await tx.users.findUnique({ where: { id } });
      if (!user) return null;

      const updated = await tx.users.update({
        where: { id },
        data: { is_active: isActive },
        select: {
          id: true,
          public_id: true,
          email: true,
          is_active: true,
          role: { select: { name: true } },
        },
      });

      await tx.audit_logs.create({
        data: {
          user_id: adminId,
          action: "update",
          table_name: "users",
          record_id: id,
          old_data: { is_active: user.is_active },
          new_data: { is_active: isActive },
        },
      });

      return updated;
    });
  }

  async findOrganizers(filters: OrganizerQuery) {
    const where: Prisma.organizersWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.search
        ? {
            OR: [
              { company_name: { contains: filters.search, mode: "insensitive" } },
              { email: { contains: filters.search, mode: "insensitive" } },
              { owner: { email: { contains: filters.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [data, total] = await prisma.$transaction([
      prisma.organizers.findMany({
        where,
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        orderBy: { created_at: "desc" },
        include: {
          owner: { select: { id: true, email: true, userProfiles: { select: { full_name: true } } } },
          _count: { select: { events: true } },
        },
      }),
      prisma.organizers.count({ where }),
    ]);

    return { data, total };
  }

  async setOrganizerStatus(id: bigint, status: OrganizerStatus, adminId: bigint) {
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const organizer = await tx.organizers.findUnique({ where: { id } });
      if (!organizer) return null;

      const updated = await tx.organizers.update({
        where: { id },
        data: { status, verified_at: status === "verified" ? new Date() : null },
      });

      await tx.audit_logs.create({
        data: {
          user_id: adminId,
          action: "update",
          table_name: "organizers",
          record_id: id,
          old_data: { status: organizer.status },
          new_data: { status },
        },
      });

      return updated;
    });
  }

  async getDashboard() {
    const [users, organizers, events, pendingEvents, paidOrders, paidAggregate, platformVoucherAggregate, recentOrders] = await Promise.all([
      prisma.users.count(),
      prisma.organizers.count(),
      prisma.events.count(),
      prisma.events.count({ where: { status: "pending_review" } }),
      prisma.orders.count({ where: { status: "paid" } }),
      prisma.orders.aggregate({ where: { status: "paid" }, _sum: { total: true, subtotal: true, discount: true, service_fee: true, tax: true } }),
      prisma.orders.aggregate({
        where: { status: "paid", voucherUsages: { some: { voucher: { event_id: null } } } },
        _sum: { discount: true },
      }),
      prisma.orders.findMany({
        take: 5,
        orderBy: { created_at: "desc" },
        select: {
          id: true,
          order_number: true,
          total: true,
          status: true,
          created_at: true,
          user: { select: { email: true } },
        },
      }),
    ]);

    return {
      totals: {
        users,
        organizers,
        events,
        pending_events: pendingEvents,
        paid_orders: paidOrders,
        paid_revenue: paidAggregate._sum.total ?? 0,
      },
      money: {
        total: paidAggregate._sum.total ?? 0,
        subtotal: paidAggregate._sum.subtotal ?? 0,
        discount: paidAggregate._sum.discount ?? 0,
        platform_discount: platformVoucherAggregate._sum.discount ?? 0,
        service_fee: paidAggregate._sum.service_fee ?? 0,
        tax: paidAggregate._sum.tax ?? 0,
      },
      recent_orders: recentOrders,
    };
  }

  async findTransactionLogs(filters: TransactionLogQuery) {
    const where: Prisma.ordersWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.start_date || filters.end_date
        ? {
            created_at: {
              ...(filters.start_date ? { gte: filters.start_date } : {}),
              ...(filters.end_date ? { lte: filters.end_date } : {}),
            },
          }
        : {}),
    };

    const [data, total] = await prisma.$transaction([
      prisma.orders.findMany({
        where,
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        orderBy: { created_at: "desc" },
        select: {
          id: true,
          public_id: true,
          order_number: true,
          subtotal: true,
          discount: true,
          service_fee: true,
          tax: true,
          total: true,
          status: true,
          created_at: true,
          user: { select: { id: true, email: true, userProfiles: { select: { full_name: true } } } },
          payments: {
            select: {
              public_id: true,
              payment_method: true,
              provider: true,
              provider_transaction_id: true,
              gross_amount: true,
              status: true,
              paid_at: true,
            },
          },
        },
      }),
      prisma.orders.count({ where }),
    ]);

    return { data, total };
  }

  // Voucher platform = voucher tanpa event_id.
  async findPlatformVouchers(filters: VoucherQuery) {
    const where: Prisma.vouchersWhereInput = {
      event_id: null,
      ...(filters.search ? { code: { contains: filters.search, mode: "insensitive" } } : {}),
      ...(filters.is_active !== undefined ? { is_active: filters.is_active } : {}),
    };

    const [data, total] = await prisma.$transaction([
      prisma.vouchers.findMany({
        where,
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        orderBy: { created_at: "desc" },
        include: { _count: { select: { voucherUsages: true } } },
      }),
      prisma.vouchers.count({ where }),
    ]);

    return { data, total };
  }

  async findPlatformVoucher(id: bigint) {
    return prisma.vouchers.findFirst({
      where: { id, event_id: null },
      include: { _count: { select: { voucherUsages: true } } },
    });
  }

  async createVoucher(data: Prisma.vouchersUncheckedCreateInput) {
    return prisma.vouchers.create({ data });
  }

  async updateVoucher(id: bigint, data: Prisma.vouchersUncheckedUpdateInput) {
    return prisma.vouchers.update({ where: { id }, data });
  }

  async deleteVoucher(id: bigint) {
    await prisma.vouchers.delete({ where: { id } });
  }

  async findAuditLogs(filters: AuditLogQuery) {
    const where: Prisma.audit_logsWhereInput = {
      ...(filters.action ? { action: filters.action } : {}),
      ...(filters.table_name ? { table_name: filters.table_name } : {}),
      ...(filters.user_id ? { user_id: filters.user_id } : {}),
      ...(filters.start_date || filters.end_date
        ? { created_at: { ...(filters.start_date ? { gte: filters.start_date } : {}), ...(filters.end_date ? { lte: filters.end_date } : {}) } }
        : {}),
    };

    const [data, total] = await prisma.$transaction([
      prisma.audit_logs.findMany({
        where,
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        orderBy: { created_at: "desc" },
        include: { user: { select: { id: true, email: true } } },
      }),
      prisma.audit_logs.count({ where }),
    ]);

    return { data, total };
  }

  async findActivityLogs(filters: ActivityLogQuery) {
    const where: Prisma.activity_logsWhereInput = filters.user_id ? { user_id: filters.user_id } : {};

    const [data, total] = await prisma.$transaction([
      prisma.activity_logs.findMany({
        where,
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        orderBy: { created_at: "desc" },
        include: { user: { select: { id: true, email: true } } },
      }),
      prisma.activity_logs.count({ where }),
    ]);

    return { data, total };
  }
}
