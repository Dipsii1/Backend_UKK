import { Router } from "express";
import { AdminController } from "./admin.controller.js";
import { AnalyticsController } from "../analytics/analytics.controller.js";
import { authenticate, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/error.middleware.js";
import { requireNumericId } from "../../middlewares/security.middleware.js";
import masterDataRouter from "../master-data/master-data.route.js";
import { eventRejectSchema, organizerStatusSchema, platformVoucherCreateSchema, platformVoucherUpdateSchema, userStatusSchema } from "./admin.validation.js";

const router = Router();

// Admin only
router.use(authenticate, authorize("admin"));

// Event approval
router.get("/events", AdminController.listEvents);
router.get("/event/:id/documents", requireNumericId, AdminController.getEventDocuments);
router.put("/event/:id/approve", requireNumericId, AdminController.approveEvent);
router.put("/event/:id/reject", requireNumericId, validate(eventRejectSchema), AdminController.rejectEvent);

// Account management
router.get("/users", AdminController.listUsers);
router.patch("/users/:id/status", requireNumericId, validate(userStatusSchema), AdminController.updateUserStatus);
router.get("/organizers", AdminController.listOrganizers);
router.get("/organizers/:id/documents", requireNumericId, AdminController.getOrganizerDocuments);
router.patch("/organizers/:id/status", requireNumericId, validate(organizerStatusSchema), AdminController.updateOrganizerStatus);

// System monitoring
router.get("/dashboard", AdminController.getDashboard);
router.get("/dashboard/charts", AnalyticsController.getAdminCharts);
router.get("/transaction-logs", AdminController.listTransactionLogs);

// Voucher platform (berlaku di semua event)
router.get("/vouchers", AdminController.listVouchers);
router.post("/vouchers", validate(platformVoucherCreateSchema), AdminController.createVoucher);
router.patch("/vouchers/:id", requireNumericId, validate(platformVoucherUpdateSchema), AdminController.updateVoucher);
router.delete("/vouchers/:id", requireNumericId, AdminController.deleteVoucher);

// Audit
router.get("/audit-logs", AdminController.listAuditLogs);
router.get("/activity-logs", AdminController.listActivityLogs);

// Master data: kategori, tag, wilayah, venue, banner
router.use(masterDataRouter);

export default router;
