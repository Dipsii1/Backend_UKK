import { Router } from "express";
import { EventController } from "./event.controller.js";
import { requireNumericId } from "../../middlewares/security.middleware.js";

const router = Router();

router.get("/", EventController.getAll);
router.get("/filters", EventController.getFilters);
router.get("/:id", requireNumericId, EventController.getById);

export default router;
