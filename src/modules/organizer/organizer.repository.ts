import { prisma } from "../../lib/prisma.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { StoredDocument } from "../../utils/document-storage.js";
import type { EventDocumentType } from "./organizer.types.js";

export class OrganizerRepository {
  async findByOwnerId(userId: bigint) {
    return prisma.organizers.findFirst({ where: { user_id: userId } });
  }

  async findCategories() {
    return prisma.event_categories.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
    });
  }

  async findCities() {
    return prisma.cities.findMany({
      select: {
        id: true,
        name: true,
        province: { select: { id: true, name: true } },
      },
      orderBy: { name: "asc" },
    });
  }

  async findProfileByOwnerId(userId: bigint) {
    const organizer = await prisma.organizers.findFirst({
      where: { user_id: userId },
      include: {
        documents: { select: { type: true } },
        owner: { select: { email: true } },
      },
    });
    if (!organizer) return null;
    const docTypes = ["business_entity", "nib", "npwp", "pic_ktp"] as const;
    const uploadedSet = new Set(organizer.documents.map((d: { type: string }) => d.type));
    return {
      public_id: organizer.public_id,
      company_name: organizer.company_name,
      slug: organizer.slug,
      logo: organizer.logo,
      email: organizer.email,
      phone: organizer.phone,
      website: organizer.website,
      description: organizer.description,
      address: organizer.address,
      status: organizer.status,
      verified_at: organizer.verified_at,
      created_at: organizer.created_at,
      account_email: organizer.owner.email,
      documents: docTypes.map((type) => ({ type, uploaded: uploadedSet.has(type) })),
    };
  }

  async findOrCreateVenue(data: { name: string; address?: string; city_id: bigint }) {
    const existing = await prisma.venues.findFirst({
      where: {
        name: { equals: data.name, mode: "insensitive" },
        city_id: data.city_id,
      },
    });
    if (existing) return existing;
    const baseSlug = data.name.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-");
    const slug = `${baseSlug || "venue"}-${Date.now().toString(36)}`;
    return prisma.venues.create({
      data: {
        name: data.name,
        address: data.address,
        city_id: data.city_id,
        slug,
      },
    });
  }

  async isSlugAvailable(slug: string, excludeId?: bigint) {
    const count = await prisma.events.count({
      where: {
        slug,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    return count === 0;
  }

  async findEvents(organizerId: bigint, page: number, limit: number) {
    const where = { organizer_id: organizerId };
    const [data, total] = await prisma.$transaction([
      prisma.events.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { created_at: "desc" },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          venue: { select: { id: true, name: true } },
          ticketTypes: { select: { id: true, quota: true, sold: true } },
        },
      }),
      prisma.events.count({ where }),
    ]);
    return { data, total };
  }

  async findEventByIdAndOrganizer(id: bigint, organizerId: bigint) {
    return prisma.events.findFirst({
      where: { id, organizer_id: organizerId },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        venue: { select: { id: true, name: true, city_id: true } },
        ticketTypes: true,
      },
    });
  }

  async createEvent(data: Prisma.eventsUncheckedCreateInput) {
    return prisma.events.create({ data });
  }

  async updateEvent(id: bigint, data: Prisma.eventsUncheckedUpdateInput) {
    return prisma.events.update({ where: { id }, data });
  }

  // Hapus tipe tiket (beserta item cart yang mereferensikannya) lalu event, secara atomik.
  async deleteEvent(id: bigint) {
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.cart_items.deleteMany({ where: { ticketType: { event_id: id } } });
      await tx.ticket_types.deleteMany({ where: { event_id: id } });
      await tx.events.delete({ where: { id } });
    });
  }

  async findEventDocuments(eventId: bigint) {
    return prisma.event_documents.findMany({
      where: { event_id: eventId },
      orderBy: { type: "asc" },
    });
  }

  async findEventDocument(eventId: bigint, type: EventDocumentType) {
    return prisma.event_documents.findUnique({
      where: { event_id_type: { event_id: eventId, type } },
    });
  }

  async upsertEventDocument(eventId: bigint, type: EventDocumentType, data: StoredDocument) {
    return prisma.event_documents.upsert({
      where: { event_id_type: { event_id: eventId, type } },
      create: { ...data, event_id: eventId, type },
      update: data,
    });
  }

  async countOrderItemsByEvent(eventId: bigint) {
    return prisma.order_items.count({ where: { ticketType: { event_id: eventId } } });
  }

  async countOrderItemsByTicket(ticketTypeId: bigint) {
    return prisma.order_items.count({ where: { ticket_type_id: ticketTypeId } });
  }

  async findTicketByIdAndOrganizer(id: bigint, organizerId: bigint) {
    return prisma.ticket_types.findFirst({
      where: { id, event: { organizer_id: organizerId } },
      include: {
        event: { select: { id: true, title: true, organizer_id: true, status: true } },
      },
    });
  }

  async findTicketsByEvent(eventId: bigint, organizerId: bigint) {
    return prisma.ticket_types.findMany({
      where: { event_id: eventId, event: { organizer_id: organizerId } },
      orderBy: [{ wave: "asc" }, { created_at: "asc" }],
    });
  }

  async createTicket(data: Prisma.ticket_typesUncheckedCreateInput) {
    return prisma.ticket_types.create({ data });
  }

  async updateTicket(id: bigint, data: Prisma.ticket_typesUncheckedUpdateInput) {
    return prisma.ticket_types.update({ where: { id }, data });
  }

  async deleteTicket(id: bigint) {
    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.cart_items.deleteMany({ where: { ticket_type_id: id } });
      await tx.ticket_types.delete({ where: { id } });
    });
  }

  async findSalesByEvent(eventId: bigint, organizerId: bigint) {
    return prisma.events.findFirst({
      where: { id: eventId, organizer_id: organizerId },
      select: {
        id: true,
        title: true,
        ticketTypes: {
          select: {
            id: true,
            public_id: true,
            name: true,
            price: true,
            quota: true,
            sold: true,
            orderItems: {
              where: { order: { status: "paid" } },
              select: { quantity: true, subtotal: true, order_id: true },
            },
          },
        },
      },
    });
  }

  // Pesanan lunas yang memuat tiket dari event milik organizer; item dibatasi ke event organizer itu.
  async findPaidOrders(organizerId: bigint, range: { from?: Date; to?: Date }) {
    return prisma.orders.findMany({
      where: {
        status: "paid",
        orderItems: { some: { ticketType: { event: { organizer_id: organizerId } } } },
        created_at: { gte: range.from, lt: range.to },
      },
      orderBy: { created_at: "desc" },
      select: {
        id: true,
        order_number: true,
        subtotal: true,
        discount: true,
        service_fee: true,
        tax: true,
        total: true,
        created_at: true,
        orderItems: {
          where: { ticketType: { event: { organizer_id: organizerId } } },
          select: { quantity: true, subtotal: true, ticketType: { select: { event: { select: { id: true, title: true } } } } },
        },
        payments: {
          where: { status: "settlement" },
          select: { payment_method: true, paid_at: true },
          take: 1,
        },
      },
    });
  }

  async listVouchers(organizerId: bigint) {
    return prisma.vouchers.findMany({
      where: { event: { organizer_id: organizerId } },
      orderBy: { created_at: "desc" },
      include: { event: { select: { id: true, title: true } }, ticketType: { select: { id: true, name: true } }, _count: { select: { voucherUsages: true } } },
    });
  }

  async findVoucher(id: bigint, organizerId: bigint) {
    return prisma.vouchers.findFirst({
      where: { id, event: { organizer_id: organizerId } },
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
    return prisma.vouchers.delete({ where: { id } });
  }
}
