import { Router } from "express";
import { MasterDataController } from "./master-data.controller.js";
import { validate } from "../../middlewares/error.middleware.js";
import { requireNumericId } from "../../middlewares/security.middleware.js";
import { masterCreateSchema, masterUpdateSchema } from "./master-data.validation.js";
import { MASTER_RESOURCES } from "./master-data.types.js";

const router = Router();

// CRUD master data; dipasang di dalam admin router sehingga sudah melewati authenticate + authorize("admin").
for (const resource of MASTER_RESOURCES) {
  router.get(`/${resource}`, MasterDataController.list(resource));
  router.post(`/${resource}`, validate(masterCreateSchema(resource)), MasterDataController.create(resource));
  router.patch(`/${resource}/:id`, requireNumericId, validate(masterUpdateSchema(resource)), MasterDataController.update(resource));
  router.delete(`/${resource}/:id`, requireNumericId, MasterDataController.remove(resource));
}

// Publik: banner aktif untuk home app
export const bannerRouter = Router();
bannerRouter.get("/", MasterDataController.listActiveBanners);

export default router;
