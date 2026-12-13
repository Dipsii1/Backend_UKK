import { Router } from "express";
import { PaymentController } from "./payment.controller.js";
import { authenticate, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/error.middleware.js";
import { rateLimit, requireNumericParam } from "../../middlewares/security.middleware.js";
import { createPaymentSchema, midtransNotificationSchema } from "./payment.validation.js";

const router = Router();

// Public webhook - dipanggil server Midtrans, keaslian dijamin oleh verifikasi signature_key.
// Router terpisah agar bisa dipasang sebelum rate limit per IP (lihat src/index.ts).
export const paymentWebhookRouter = Router();
paymentWebhookRouter.post("/midtrans/webhook", validate(midtransNotificationSchema), PaymentController.midtransWebhook);

// Buyer only
router.use(authenticate, authorize("buyer"));
router.post("/:orderId", requireNumericParam("orderId"), validate(createPaymentSchema), PaymentController.create);
// Tiap panggilan memakai Server Key ke Status API Midtrans; dibatasi agar satu klien tidak membuat key kita kena limit.
router.post("/:orderId/sync", rateLimit(60_000, 30), requireNumericParam("orderId"), PaymentController.sync);

export default router;
