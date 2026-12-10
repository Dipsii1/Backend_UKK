import { OrganizerRepository } from "./organizer.repository.js";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../utils/app-error.js";
import type { EventDocumentType, EventInput, MemberInput, TicketInput, VoucherInput } from "./organizer.types.js";
import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { env } from "../../config/env.js";
import { toNumber } from "../../utils/currency.js";
import { documentStorage, EVENT_DOCUMENT_TYPES, imageStorage, type DocumentFile, type EventImageKind } from "../../utils/document-storage.js";
import { slugify } from "../../utils/text.js";

// Event hanya bisa diubah strukturnya sebelum diajukan / setelah ditolak.
const EDITABLE_EVENT_STATUSES = ["draft", "rejected"];

// Kata sandi sementara ditampilkan sekali ke pengelola tim; yang disimpan hanya hash-nya.
const temporaryPassword = async () => {
  const password = randomBytes(9).toString("base64url");
  return { password, hash: await bcrypt.hash(password, env.BCRYPT_ROUNDS) };
};

export class OrganizerService {
  constructor(private readonly organizerRepo: OrganizerRepository = new OrganizerRepository()) {}

  private async organizerFor(userId: bigint, requireVerified = false) {
    const organizer = await this.organizerRepo.findByOwnerId(userId);
    if (!organizer) throw new ForbiddenError("Akun ini belum terdaftar sebagai organizer");
    if (requireVerified && organizer.status !== "verified") {
      throw new ForbiddenError("Organizer belum diverifikasi admin");
    }
    return organizer;
  }

  private async editableEvent(userId: bigint, eventId: bigint) {
    const organizer = await this.organizerFor(userId, true);
    const event = await this.organizerRepo.findEventByIdAndOrganizer(eventId, organizer.id);
    if (!event) throw new NotFoundError("Festival tidak ditemukan");
    return event;
  }

  private assertEditable(status: string) {
    if (!EDITABLE_EVENT_STATUSES.includes(status)) {
      throw new ConflictError("Festival yang sudah diajukan atau dipublikasikan tidak dapat diubah");
    }
  }

  private validateEventDates(data: Partial<EventInput>) {
    if (data.start_at && data.end_at && data.end_at <= data.start_at) {
      throw new ValidationError("Waktu event tidak valid", [
        { field: "end_at", message: "Harus setelah start_at" },
      ]);
    }
    if (data.sales_start_at && data.sales_end_at && data.sales_end_at <= data.sales_start_at) {
      throw new ValidationError("Periode penjualan tidak valid", [
        { field: "sales_end_at", message: "Harus setelah sales_start_at" },
      ]);
    }
  }

  async listCategories() {
    return this.organizerRepo.findCategories();
  }

  async listCities() {
    return this.organizerRepo.findCities();
  }

  async getProfile(userId: bigint) {
    const profile = await this.organizerRepo.findProfileByOwnerId(userId);
    if (!profile) throw new NotFoundError("Profil organizer tidak ditemukan");
    return profile;
  }

  async listEvents(userId: bigint, page: number, limit: number) {
    const organizer = await this.organizerFor(userId);
    const result = await this.organizerRepo.findEvents(organizer.id, page, limit);
    return { ...result, page, limit, totalPages: Math.ceil(result.total / limit) };
  }

  async getEvent(userId: bigint, eventId: bigint) {
    const organizer = await this.organizerFor(userId);
    const event = await this.organizerRepo.findEventByIdAndOrganizer(eventId, organizer.id);
    if (!event) throw new NotFoundError("Festival tidak ditemukan");
    return event;
  }

  async createEvent(userId: bigint, data: EventInput) {
    const organizer = await this.organizerFor(userId, true);
    this.validateEventDates(data);

    let venueId = data.venue_id;
    if (!venueId && data.venue) {
      const createdVenue = await this.organizerRepo.findOrCreateVenue(data.venue);
      venueId = createdVenue.id;
    }
    if (!venueId) {
      throw new ValidationError("Venue tidak valid", [{ field: "venue", message: "Venue wajib diisi" }]);
    }

    let slug = data.slug;
    if (!slug) {
      const baseSlug = slugify(data.title || "event");
      slug = baseSlug || "event";
      const available = await this.organizerRepo.isSlugAvailable(slug);
      if (!available) {
        slug = `${slug}-${Date.now().toString(36)}`;
      }
    }

    const { venue: _v, venue_id: _vid, ...rest } = data;
    return this.organizerRepo.createEvent({
      ...rest,
      venue_id: venueId,
      slug,
      organizer_id: organizer.id,
    });
  }

  async updateEvent(userId: bigint, eventId: bigint, data: Partial<EventInput>) {
    const event = await this.editableEvent(userId, eventId);
    this.assertEditable(event.status);
    this.validateEventDates({
      start_at: data.start_at ?? event.start_at,
      end_at: data.end_at ?? event.end_at,
      sales_start_at: data.sales_start_at ?? event.sales_start_at ?? undefined,
      sales_end_at: data.sales_end_at ?? event.sales_end_at ?? undefined,
    });

    let venueId = data.venue_id;
    if (!venueId && data.venue) {
      const createdVenue = await this.organizerRepo.findOrCreateVenue(data.venue);
      venueId = createdVenue.id;
    }

    let slug = data.slug;
    if (slug && slug !== event.slug) {
      const available = await this.organizerRepo.isSlugAvailable(slug, eventId);
      if (!available) {
        slug = `${slug}-${Date.now().toString(36)}`;
      }
    }

    const { venue: _v, venue_id: _vid, ...rest } = data;
    return this.organizerRepo.updateEvent(eventId, {
      ...rest,
      ...(venueId ? { venue_id: venueId } : {}),
      ...(slug ? { slug } : {}),
    });
  }

  async deleteEvent(userId: bigint, eventId: bigint) {
    const event = await this.editableEvent(userId, eventId);
    if (event.ticketTypes.some((ticket) => ticket.sold > 0)) {
      throw new ConflictError("Festival dengan tiket terjual tidak dapat dihapus");
    }
    if ((await this.organizerRepo.countOrderItemsByEvent(eventId)) > 0) {
      throw new ConflictError("Festival yang sudah memiliki order tidak dapat dihapus");
    }
    await this.organizerRepo.deleteEvent(eventId);
  }

  async submitEvent(userId: bigint, eventId: bigint) {
    const event = await this.editableEvent(userId, eventId);
    this.assertEditable(event.status);
    if (event.ticketTypes.length === 0) {
      throw new ConflictError("Festival harus memiliki minimal satu tipe tiket sebelum diajukan");
    }
    // Berkas verifikasi dibuat opsional sementara agar organizer dapat langsung mengajukan event untuk pengujian
    return this.organizerRepo.updateEvent(eventId, { status: "pending_review", rejected_reason: null });
  }

  async listEventDocuments(userId: bigint, eventId: bigint) {
    await this.getEvent(userId, eventId);
    const documents = await this.organizerRepo.findEventDocuments(eventId);
    return documents.map(documentStorage.toOutput);
  }

  async uploadEventDocument(userId: bigint, eventId: bigint, type: EventDocumentType, file: DocumentFile) {
    const event = await this.editableEvent(userId, eventId);
    this.assertEditable(event.status);
    const previous = await this.organizerRepo.findEventDocument(eventId, type);
    const stored = await documentStorage.upload(file, "event-documents");
    const document = await this.organizerRepo.upsertEventDocument(eventId, type, stored).catch(async (error: unknown) => {
      await documentStorage.remove(stored.storage_key).catch(() => undefined);
      throw error;
    });
    // shortcut: file lama dihapus best-effort; bila gagal tertinggal di Cloudinary. Tambah job cleanup bila volume besar.
    if (previous) await documentStorage.remove(previous.storage_key).catch(() => undefined);
    return documentStorage.toOutput(document);
  }

  // Poster sekaligus jadi thumbnail daftar event.
  async uploadEventImage(userId: bigint, eventId: bigint, kind: EventImageKind, file: DocumentFile) {
    const event = await this.editableEvent(userId, eventId);
    this.assertEditable(event.status);
    if (file.mimetype === "application/pdf") {
      throw new ValidationError("Berkas tidak valid", [{ field: "file", message: "Gambar harus JPG atau PNG" }]);
    }
    const url = await imageStorage.upload(file, `events/${eventId}/${kind}`);
    await this.organizerRepo.updateEvent(eventId, kind === "poster" ? { poster: url, thumbnail: url } : { banner: url });
    return { [kind]: url };
  }

  async listTickets(userId: bigint, eventId: bigint) {
    await this.getEvent(userId, eventId);
    const organizer = await this.organizerFor(userId);
    return this.organizerRepo.findTicketsByEvent(eventId, organizer.id);
  }

  private validateTicketDates(data: Partial<TicketInput>) {
    if (data.sale_start_at && data.sale_end_at && data.sale_end_at <= data.sale_start_at) {
      throw new ValidationError("Periode penjualan tiket tidak valid", [
        { field: "sale_end_at", message: "Harus setelah sale_start_at" },
      ]);
    }
  }

  async createTicket(userId: bigint, data: TicketInput) {
    const event = await this.editableEvent(userId, data.event_id);
    // Event published boleh ditambah tiket gelombang baru selama event belum berakhir.
    if (event.status === "published") {
      if (event.end_at <= new Date()) throw new ConflictError("Festival sudah berakhir");
    } else {
      this.assertEditable(event.status);
    }
    this.validateTicketDates(data);
    const status = data.quota === 0 ? "sold_out" : (data.status ?? "active");
    return this.organizerRepo.createTicket({ ...data, status });
  }

  async getTicket(userId: bigint, ticketId: bigint) {
    const organizer = await this.organizerFor(userId);
    const ticket = await this.organizerRepo.findTicketByIdAndOrganizer(ticketId, organizer.id);
    if (!ticket) throw new NotFoundError("Tiket tidak ditemukan");
    return ticket;
  }

  private async ownedTicket(userId: bigint, ticketId: bigint) {
    const organizer = await this.organizerFor(userId, true);
    const ticket = await this.organizerRepo.findTicketByIdAndOrganizer(ticketId, organizer.id);
    if (!ticket) throw new NotFoundError("Tiket tidak ditemukan");
    return ticket;
  }

  async updateTicket(userId: bigint, ticketId: bigint, data: Partial<Omit<TicketInput, "event_id">>) {
    const ticket = await this.ownedTicket(userId, ticketId);
    // Kuota/status boleh diubah kapan saja; harga dikunci setelah event diajukan.
    if (data.price !== undefined) this.assertEditable(ticket.event.status);
    this.validateTicketDates({
      sale_start_at: data.sale_start_at ?? ticket.sale_start_at ?? undefined,
      sale_end_at: data.sale_end_at ?? ticket.sale_end_at ?? undefined,
    });
    if (data.quota !== undefined && data.quota < ticket.sold) {
      throw new ConflictError("Kuota tidak boleh lebih kecil dari tiket yang sudah terjual");
    }
    const quota = data.quota ?? ticket.quota;
    const status = quota <= ticket.sold ? "sold_out" : data.status;
    return this.organizerRepo.updateTicket(ticketId, { ...data, ...(status ? { status } : {}) });
  }

  async deleteTicket(userId: bigint, ticketId: bigint) {
    const ticket = await this.ownedTicket(userId, ticketId);
    this.assertEditable(ticket.event.status);
    if (ticket.sold > 0) {
      throw new ConflictError("Tiket yang sudah terjual tidak dapat dihapus");
    }
    if ((await this.organizerRepo.countOrderItemsByTicket(ticketId)) > 0) {
      throw new ConflictError("Tiket yang sudah memiliki order tidak dapat dihapus");
    }
    await this.organizerRepo.deleteTicket(ticketId);
  }

  async getSales(userId: bigint, eventId: bigint) {
    const organizer = await this.organizerFor(userId);
    const event = await this.organizerRepo.findSalesByEvent(eventId, organizer.id);
    if (!event) throw new NotFoundError("Festival tidak ditemukan");
    const ticketTypes = event.ticketTypes.map((ticket) => {
      const ticketsSold = ticket.orderItems.reduce((total, item) => total + item.quantity, 0);
      const revenue = ticket.orderItems.reduce((total, item) => total + toNumber(item.subtotal), 0);
      return { id: ticket.id, public_id: ticket.public_id, name: ticket.name, price: toNumber(ticket.price), quota: ticket.quota, sold: ticket.sold, available: Math.max(ticket.quota - ticket.sold, 0), paid_tickets: ticketsSold, revenue, paid_order_ids: ticket.orderItems.map((item) => item.order_id) };
    });
    const orderIds = new Set(ticketTypes.flatMap((ticket) => ticket.paid_order_ids.map(String)));
    return {
      event: { id: event.id, title: event.title },
      summary: { paid_orders: orderIds.size, paid_tickets: ticketTypes.reduce((total, ticket) => total + ticket.paid_tickets, 0), revenue: ticketTypes.reduce((total, ticket) => total + ticket.revenue, 0), quota: ticketTypes.reduce((total, ticket) => total + ticket.quota, 0), sold: ticketTypes.reduce((total, ticket) => total + ticket.sold, 0) },
      ticket_types: ticketTypes.map(({ paid_order_ids, ...ticket }) => ticket),
    };
  }

  async getFinance(userId: bigint, range: { from?: Date; to?: Date }) {
    const organizer = await this.organizerFor(userId);
    const orders = await this.organizerRepo.findPaidOrders(organizer.id, range);
    const events = new Map<string, { id: bigint; title: string; ticket_sales: number; tickets: number; orders: number }>();
    const summary = { ticket_sales: 0, discount: 0, platform_discount: 0, service_fee: 0, tax: 0, total: 0, orders: orders.length, tickets: 0 };
    const transactions = orders.map((order) => {
      const items = order.orderItems;
      const payment = order.payments[0];
      const ticketSales = items.reduce((total, item) => total + toNumber(item.subtotal), 0);
      const tickets = items.reduce((total, item) => total + item.quantity, 0);
      // Biaya, pajak, dan diskon pesanan dibagi proporsional bila pesanan juga memuat tiket organizer lain.
      const share = toNumber(order.subtotal) > 0 ? ticketSales / toNumber(order.subtotal) : 1;
      // Diskon voucher platform (event_id null) ditanggung platform, bukan organizer.
      const platformFunded = order.voucherUsages?.[0]?.voucher.event_id === null;
      const discount = toNumber(order.discount) * share;
      const fees = {
        discount: platformFunded ? 0 : discount,
        platform_discount: platformFunded ? discount : 0,
        service_fee: toNumber(order.service_fee) * share,
        tax: toNumber(order.tax) * share,
      };
      summary.ticket_sales += ticketSales;
      summary.discount += fees.discount;
      summary.platform_discount += fees.platform_discount;
      summary.service_fee += fees.service_fee;
      summary.tax += fees.tax;
      summary.tickets += tickets;
      for (const item of items) {
        const event = item.ticketType.event;
        const row = events.get(String(event.id)) ?? { id: event.id, title: event.title, ticket_sales: 0, tickets: 0, orders: 0 };
        row.ticket_sales += toNumber(item.subtotal);
        row.tickets += item.quantity;
        events.set(String(event.id), row);
      }
      for (const id of new Set(items.map((item) => String(item.ticketType.event.id)))) events.get(id)!.orders += 1;
      const total = ticketSales - fees.discount - fees.platform_discount + fees.service_fee + fees.tax;
      summary.total += total;
      return {
        order_number: order.order_number,
        event: items[0]?.ticketType.event.title ?? null,
        tickets,
        ticket_sales: ticketSales,
        ...fees,
        total,
        payment_method: payment?.payment_method ?? null,
        paid_at: payment?.paid_at ?? order.created_at,
      };
    });
    const round = (value: number) => Math.round(value * 100) / 100;
    return {
      summary: { ...summary, discount: round(summary.discount), platform_discount: round(summary.platform_discount), service_fee: round(summary.service_fee), tax: round(summary.tax), total: round(summary.total), net: round(summary.ticket_sales - summary.discount) },
      events: [...events.values()].sort((a, b) => b.ticket_sales - a.ticket_sales),
      transactions: transactions.slice(0, 50).map((row) => ({ ...row, discount: round(row.discount), platform_discount: round(row.platform_discount), service_fee: round(row.service_fee), tax: round(row.tax), total: round(row.total) })),
    };
  }

  async listVouchers(userId: bigint) {
    const organizer = await this.organizerFor(userId);
    const vouchers = await this.organizerRepo.listVouchers(organizer.id);
    return vouchers.map(({ _count, ...voucher }) => ({ ...voucher, used: _count.voucherUsages }));
  }

  async createVoucher(userId: bigint, input: VoucherInput) {
    const organizer = await this.organizerFor(userId, true);
    const event = await this.organizerRepo.findEventByIdAndOrganizer(input.event_id, organizer.id);
    if (!event) throw new NotFoundError("Festival tidak ditemukan");
    if (input.ticket_type_id && !event.ticketTypes.some((ticket) => ticket.id === input.ticket_type_id)) {
      throw new ValidationError("Kelas tiket bukan milik event ini");
    }
    if (input.discount_type === "percentage" && input.discount_value > 100) {
      throw new ValidationError("Diskon persen maksimal 100");
    }
    if (input.start_at && input.end_at && input.end_at <= input.start_at) {
      throw new ValidationError("Tanggal berakhir harus setelah tanggal mulai");
    }
    return this.organizerRepo.createVoucher({ ...input, code: input.code.toUpperCase() });
  }

  private async ownVoucher(userId: bigint, id: bigint) {
    const organizer = await this.organizerFor(userId);
    const voucher = await this.organizerRepo.findVoucher(id, organizer.id);
    if (!voucher) throw new NotFoundError("Voucher tidak ditemukan");
    return voucher;
  }

  async setVoucherActive(userId: bigint, id: bigint, isActive: boolean) {
    await this.ownVoucher(userId, id);
    return this.organizerRepo.updateVoucher(id, { is_active: isActive });
  }

  async deleteVoucher(userId: bigint, id: bigint) {
    const voucher = await this.ownVoucher(userId, id);
    // Voucher terpakai tetap disimpan agar riwayat pesanan utuh; nonaktifkan saja.
    if (voucher._count.voucherUsages > 0) throw new ConflictError("Voucher sudah dipakai, nonaktifkan saja");
    await this.organizerRepo.deleteVoucher(id);
  }

  async listTeam(userId: bigint) {
    const organizer = await this.organizerFor(userId);
    const team = await this.organizerRepo.listTeam(organizer.id);
    const person = (user: { email: string; userProfiles: { full_name: string | null }[] }) => ({ email: user.email, full_name: user.userProfiles[0]?.full_name ?? null });
    const members = (team?.members ?? []).map(({ user, ...member }) => ({ ...member, ...person(user) }));
    return {
      me: organizer.user_id === userId ? "owner" : (team?.members.find((member) => member.user_id === userId)?.role ?? null),
      owner: team ? person(team.owner) : null,
      members: members.map(({ user_id: _userId, ...member }) => member),
    };
  }

  async addMember(userId: bigint, input: MemberInput) {
    const organizer = await this.organizerFor(userId);
    const { password, hash } = await temporaryPassword();
    const member = await this.organizerRepo.createMember(organizer.id, { ...input, email: input.email.toLowerCase(), password: hash });
    return { ...member, email: input.email.toLowerCase(), full_name: input.full_name, temporary_password: password };
  }

  private async ownMember(userId: bigint, id: bigint) {
    const organizer = await this.organizerFor(userId);
    const member = await this.organizerRepo.findMember(id, organizer.id);
    if (!member) throw new NotFoundError("Anggota tidak ditemukan");
    if (member.user_id === userId) throw new ForbiddenError("Tidak bisa mengubah peran atau menghapus diri sendiri");
    return member;
  }

  async setMemberRole(userId: bigint, id: bigint, role: MemberInput["role"]) {
    await this.ownMember(userId, id);
    return this.organizerRepo.updateMemberRole(id, role);
  }

  async resetMemberPassword(userId: bigint, id: bigint) {
    const member = await this.ownMember(userId, id);
    const { password, hash } = await temporaryPassword();
    await this.organizerRepo.resetMemberPassword(member.user_id, hash);
    return { temporary_password: password };
  }

  async removeMember(userId: bigint, id: bigint) {
    const member = await this.ownMember(userId, id);
    await this.organizerRepo.removeMember(id, member.user_id);
  }
}
