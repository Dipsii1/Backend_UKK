import { Router } from "express";
import { OrderController } from "./order.controller.js";
import { authenticate, authorize } from "../../middlewares/auth.middleware.js";

const router = Router();

// Buyer only - riwayat order milik sendiri
router.use(authenticate, authorize("buyer"));
router.get("/", OrderController.getMine);

export default router;
