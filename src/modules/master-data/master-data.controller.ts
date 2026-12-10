import type { Request, Response } from "express";
import { MasterDataRepository } from "./master-data.repository.js";
import { MasterDataService } from "./master-data.service.js";
import { sendSuccess } from "../../utils/api-response.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { parseSchema } from "../../utils/validation.js";
import { masterQuerySchema } from "./master-data.validation.js";
import { MASTER_LABELS } from "./master-data.types.js";
import type { MasterResource } from "./master-data.types.js";

const masterService = new MasterDataService(new MasterDataRepository());

export class MasterDataController {
  static list = (resource: MasterResource) => asyncHandler(async (req: Request, res: Response) => {
    const filters = parseSchema(masterQuerySchema, req.query);
    const result = await masterService.list(resource, filters);
    sendSuccess(res, result, `Daftar ${MASTER_LABELS[resource].toLowerCase()} berhasil diambil`);
  });

  static create = (resource: MasterResource) => asyncHandler(async (req: Request, res: Response) => {
    const item = await masterService.create(resource, req.body);
    sendSuccess(res, item, `${MASTER_LABELS[resource]} berhasil dibuat`, 201);
  });

  static update = (resource: MasterResource) => asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    const item = await masterService.update(resource, id, req.body);
    sendSuccess(res, item, `${MASTER_LABELS[resource]} berhasil diperbarui`);
  });

  static remove = (resource: MasterResource) => asyncHandler(async (req: Request, res: Response) => {
    const id = BigInt(req.params.id as string);
    await masterService.remove(resource, id);
    sendSuccess(res, null, `${MASTER_LABELS[resource]} berhasil dihapus`);
  });

  static listActiveBanners = asyncHandler(async (_req: Request, res: Response) => {
    const banners = await masterService.listActiveBanners();
    sendSuccess(res, banners, "Daftar banner berhasil diambil");
  });
}
