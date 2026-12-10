import type { OrganizerStatus } from "../../generated/prisma/client.js";
import { ConflictError, NotFoundError, ValidationError } from "../../utils/app-error.js";
import { AdminRepository } from "./admin.repository.js";
import { emitToAll, emitToUser } from "../../lib/socket.js";
import { documentStorage, ORGANIZER_DOCUMENT_TYPES } from "../../utils/document-storage.js";
import type { ActivityLogQuery, AuditLogQuery, EventQuery, OrganizerQuery, PlatformVoucherInput, TransactionLogQuery, UserQuery, VoucherQuery } from "./admin.types.js";

export class AdminService {
  constructor(private readonly adminRepo: AdminRepository = new AdminRepository()) {}

  async listEvents(filters: EventQuery) {
    const result = await this.adminRepo.findEvents(filters);
    return {
      ...result,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(result.total / filters.limit),
    };
  }

  async approveEvent(eventId: bigint, adminId: bigint) {
    const result = await this.adminRepo.approveEvent(eventId, adminId);
    if (!result) throw new NotFoundError("Event tidak ditemukan");
    if (!result.event && result.currentStatus !== "pending_review") {
      throw new ConflictError("Hanya event dengan status pending_review yang dapat disetujui");
    }
    if (!result.event) {
      throw new ConflictError("Organizer event belum terverifikasi");
    }
    // Client yang terhubung me-refresh daftar event tanpa restart aplikasi.
    emitToAll("event:published", { id: result.event.id, public_id: result.event.public_id, title: result.event.title });
    emitToUser(result.notification.user_id, "notification:new", result.notification);
    return result.event;
  }

  async rejectEvent(eventId: bigint, adminId: bigint, reason: string) {
    const result = await this.adminRepo.rejectEvent(eventId, adminId, reason);
    if (!result) throw new NotFoundError("Event tidak ditemukan");
    if (!result.event) {
      throw new ConflictError("Hanya event dengan status pending_review yang dapat ditolak");
    }
    // Hanya ke organizer pemilik: penolakan tidak perlu disiarkan.
    emitToUser(result.notification.user_id, "event:rejected", { id: result.event.id, public_id: result.event.public_id, title: result.event.title });
    emitToUser(result.notification.user_id, "notification:new", result.notification);
    return result.event;
  }

  async listUsers(filters: UserQuery) {
    const result = await this.adminRepo.findUsers(filters);
    return {
      ...result,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(result.total / filters.limit),
    };
  }

  async updateUserStatus(id: bigint, isActive: boolean, adminId: bigint) {
    if (id === adminId && !isActive) {
      throw new ConflictError("Admin tidak dapat menonaktifkan akunnya sendiri");
    }
    const user = await this.adminRepo.setUserActive(id, isActive, adminId);
    if (!user) throw new NotFoundError("Pengguna tidak ditemukan");
    return user;
  }

  async listOrganizers(filters: OrganizerQuery) {
    const result = await this.adminRepo.findOrganizers(filters);
    return {
      ...result,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(result.total / filters.limit),
    };
  }

  async updateOrganizerStatus(id: bigint, status: OrganizerStatus, adminId: bigint) {
    if (status === "verified") {
      const organizer = await this.adminRepo.findOrganizerDocuments(id);
      if (!organizer) throw new NotFoundError("Organizer tidak ditemukan");
      if (organizer.documents.length < ORGANIZER_DOCUMENT_TYPES.length) {
        throw new ConflictError("Berkas legalitas organizer belum lengkap");
      }
    }
    const organizer = await this.adminRepo.setOrganizerStatus(id, status, adminId);
    if (!organizer) throw new NotFoundError("Organizer tidak ditemukan");
    return organizer;
  }

  async getOrganizerDocuments(id: bigint) {
    const organizer = await this.adminRepo.findOrganizerDocuments(id);
    if (!organizer) throw new NotFoundError("Organizer tidak ditemukan");
    return organizer.documents.map(documentStorage.toOutput);
  }

  async getEventDocuments(id: bigint) {
    const event = await this.adminRepo.findEventDocuments(id);
    if (!event) throw new NotFoundError("Event tidak ditemukan");
    return event.documents.map(documentStorage.toOutput);
  }

  // Uang pesanan lunas: total = hak organizer + pendapatan platform + PPN.
  async getDashboard() {
    const { money, ...dashboard } = await this.adminRepo.getDashboard();
    const n = (value: unknown) => Number(value ?? 0);
    const organizerDiscount = n(money.discount) - n(money.platform_discount);
    return {
      ...dashboard,
      revenue: {
        gross_volume: n(money.total),
        organizer_share: n(money.subtotal) - organizerDiscount,
        platform_revenue: n(money.service_fee) - n(money.platform_discount),
        service_fee: n(money.service_fee),
        platform_discount: n(money.platform_discount),
        tax_collected: n(money.tax),
      },
    };
  }

  async listTransactionLogs(filters: TransactionLogQuery) {
    if (filters.start_date && filters.end_date && filters.end_date < filters.start_date) {
      throw new ValidationError("Rentang tanggal tidak valid", [
        { field: "end_date", message: "Harus setelah start_date" },
      ]);
    }
    const result = await this.adminRepo.findTransactionLogs(filters);
    return {
      ...result,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(result.total / filters.limit),
    };
  }

  private paginate<T>(result: { data: T[]; total: number }, filters: { page: number; limit: number }) {
    return { ...result, page: filters.page, limit: filters.limit, totalPages: Math.ceil(result.total / filters.limit) };
  }

  async listPlatformVouchers(filters: VoucherQuery) {
    const result = await this.adminRepo.findPlatformVouchers(filters);
    const data = result.data.map(({ _count, ...voucher }) => ({ ...voucher, used: _count.voucherUsages }));
    return this.paginate({ data, total: result.total }, filters);
  }

  async createPlatformVoucher(input: PlatformVoucherInput) {
    if (input.discount_type === "percentage" && input.discount_value > 100) {
      throw new ValidationError("Diskon persen maksimal 100");
    }
    if (input.start_at && input.end_at && input.end_at <= input.start_at) {
      throw new ValidationError("Tanggal berakhir harus setelah tanggal mulai");
    }
    return this.adminRepo.createVoucher({ ...input, code: input.code.toUpperCase(), event_id: null });
  }

  private async platformVoucher(id: bigint) {
    const voucher = await this.adminRepo.findPlatformVoucher(id);
    if (!voucher) throw new NotFoundError("Voucher tidak ditemukan");
    return voucher;
  }

  async setPlatformVoucherActive(id: bigint, isActive: boolean) {
    await this.platformVoucher(id);
    return this.adminRepo.updateVoucher(id, { is_active: isActive });
  }

  async deletePlatformVoucher(id: bigint) {
    const voucher = await this.platformVoucher(id);
    // Voucher terpakai tetap disimpan agar riwayat pesanan utuh; nonaktifkan saja.
    if (voucher._count.voucherUsages > 0) throw new ConflictError("Voucher sudah dipakai, nonaktifkan saja");
    await this.adminRepo.deleteVoucher(id);
  }

  async listAuditLogs(filters: AuditLogQuery) {
    if (filters.start_date && filters.end_date && filters.end_date < filters.start_date) {
      throw new ValidationError("Rentang tanggal tidak valid", [
        { field: "end_date", message: "Harus setelah start_date" },
      ]);
    }
    return this.paginate(await this.adminRepo.findAuditLogs(filters), filters);
  }

  async listActivityLogs(filters: ActivityLogQuery) {
    return this.paginate(await this.adminRepo.findActivityLogs(filters), filters);
  }
}
