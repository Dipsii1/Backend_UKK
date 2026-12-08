import type { Request, Response } from "express";
import { OrganizerRepository } from "./organizer.repository.js";
import { OrganizerService } from "./organizer.service.js";
import { sendSuccess } from "../../utils/api-response.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { paginationSchema, parseSchema } from "../../utils/validation.js";
import { eventDocumentParamsSchema, eventImageParamsSchema } from "./organizer.validation.js";

const organizerService = new OrganizerService(new OrganizerRepository());

export class OrganizerController {
  static listCategories = asyncHandler(async (_req: Request, res: Response) => {
    const categories = await organizerService.listCategories();
    sendSuccess(res, categories, "Daftar kategori berhasil diambil");
  });

  static listCities = asyncHandler(async (_req: Request, res: Response) => {
    const cities = await organizerService.listCities();
    sendSuccess(res, cities, "Daftar kota berhasil diambil");
  });

  static getProfile = asyncHandler(async (req: Request, res: Response) => {
    const profile = await organizerService.getProfile(req.userId!);
    sendSuccess(res, profile, "Profil organizer berhasil diambil");
  });

  static listEvents = asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parseSchema(paginationSchema, req.query);
    const events = await organizerService.listEvents(req.userId!, page, limit);
    sendSuccess(res, events, "Daftar festival berhasil diambil");
  });

  static getEvent = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const event = await organizerService.getEvent(req.userId!, id);
    sendSuccess(res, event, "Detail festival berhasil diambil");
  });

  static createEvent = asyncHandler(async (req: Request, res: Response) => {
    const event = await organizerService.createEvent(req.userId!, req.body);
    sendSuccess(res, event, "Festival berhasil dibuat", 201);
  });

  static updateEvent = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const event = await organizerService.updateEvent(req.userId!, id, req.body);
    sendSuccess(res, event, "Festival berhasil diperbarui");
  });

  static deleteEvent = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    await organizerService.deleteEvent(req.userId!, id);
    res.status(204).send();
  });

  static submitEvent = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const event = await organizerService.submitEvent(req.userId!, id);
    sendSuccess(res, event, "Festival berhasil diajukan untuk direview admin");
  });

  static listEventDocuments = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const documents = await organizerService.listEventDocuments(req.userId!, id);
    sendSuccess(res, documents, "Berkas festival berhasil diambil");
  });

  static uploadEventDocument = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const { type } = parseSchema(eventDocumentParamsSchema, { type: req.params.type });
    const file = (req.files as Record<string, Express.Multer.File[]>).file[0];
    const document = await organizerService.uploadEventDocument(req.userId!, id, type, file);
    sendSuccess(res, document, "Berkas festival berhasil diunggah");
  });

  static uploadEventImage = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const { kind } = parseSchema(eventImageParamsSchema, { kind: req.params.kind });
    const file = (req.files as Record<string, Express.Multer.File[]>).file[0];
    const image = await organizerService.uploadEventImage(req.userId!, id, kind, file);
    sendSuccess(res, image, "Gambar festival berhasil diunggah");
  });

  static listTickets = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const tickets = await organizerService.listTickets(req.userId!, id);
    sendSuccess(res, tickets, "Daftar tiket berhasil diambil");
  });

  static getTicket = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const ticket = await organizerService.getTicket(req.userId!, id);
    sendSuccess(res, ticket, "Detail tiket berhasil diambil");
  });

  static createTicket = asyncHandler(async (req: Request, res: Response) => {
    const ticket = await organizerService.createTicket(req.userId!, req.body);
    sendSuccess(res, ticket, "Tiket berhasil dibuat", 201);
  });

  static updateTicket = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const ticket = await organizerService.updateTicket(req.userId!, id, req.body);
    sendSuccess(res, ticket, "Tiket dan kuota berhasil diperbarui");
  });

  static deleteTicket = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    await organizerService.deleteTicket(req.userId!, id);
    res.status(204).send();
  });

  static getSales = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const sales = await organizerService.getSales(req.userId!, id);
    sendSuccess(res, sales, "Monitoring penjualan berhasil diambil");
  });

  static getFinance = asyncHandler(async (req: Request, res: Response) => {
    // Tanggal opsional YYYY-MM-DD; end_date inklusif.
    const day = (value: unknown) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+07:00`) : undefined);
    const from = day(req.query.start_date);
    const end = day(req.query.end_date);
    const to = end ? new Date(end.getTime() + 86_400_000) : undefined;
    const finance = await organizerService.getFinance(req.userId!, { from, to });
    sendSuccess(res, finance, "Laporan keuangan berhasil diambil");
  });

  static listVouchers = asyncHandler(async (req: Request, res: Response) => {
    sendSuccess(res, await organizerService.listVouchers(req.userId!), "Daftar voucher berhasil diambil");
  });

  static createVoucher = asyncHandler(async (req: Request, res: Response) => {
    sendSuccess(res, await organizerService.createVoucher(req.userId!, req.body), "Voucher berhasil dibuat", 201);
  });

  static updateVoucher = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    sendSuccess(res, await organizerService.setVoucherActive(req.userId!, id, req.body.is_active), "Voucher berhasil diperbarui");
  });

  static deleteVoucher = asyncHandler(async (req: Request, res: Response) => {
    await organizerService.deleteVoucher(req.userId!, BigInt(req.params.id as string));
    res.status(204).send();
  });

  static listTeam = asyncHandler(async (req: Request, res: Response) => {
    sendSuccess(res, await organizerService.listTeam(req.userId!), "Daftar tim berhasil diambil");
  });

  static addMember = asyncHandler(async (req: Request, res: Response) => {
    sendSuccess(res, await organizerService.addMember(req.userId!, req.body), "Anggota berhasil ditambahkan", 201);
  });

  static updateMember = asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    sendSuccess(res, await organizerService.setMemberRole(req.userId!, id, req.body.role), "Peran anggota berhasil diubah");
  });

  static resetMemberPassword = asyncHandler(async (req: Request, res: Response) => {
    const result = await organizerService.resetMemberPassword(req.userId!, BigInt(req.params.id as string));
    sendSuccess(res, result, "Kata sandi anggota berhasil direset");
  });

  static removeMember = asyncHandler(async (req: Request, res: Response) => {
    await organizerService.removeMember(req.userId!, BigInt(req.params.id as string));
    res.status(204).send();
  });
}
