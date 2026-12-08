import { Router } from "express";
import { OrganizerController } from "./organizer.controller.js";
import { AnalyticsController } from "../analytics/analytics.controller.js";
import { authenticate, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/error.middleware.js";
import { requireNumericId } from "../../middlewares/security.middleware.js";
import { uploadDocuments } from "../../middlewares/upload.middleware.js";
import { organizerRoleGuard } from "../../utils/organizer-access.js";
import {
  eventCreateSchema,
  eventUpdateSchema,
  ticketCreateSchema,
  ticketUpdateSchema,
  voucherCreateSchema,
  voucherUpdateSchema,
  memberCreateSchema,
  memberUpdateSchema,
} from "./organizer.validation.js";

const router = Router();

// Organizer only
router.use(authenticate, authorize("organizer"), organizerRoleGuard);

// Festival management
router.get("/categories", OrganizerController.listCategories);
router.get("/cities", OrganizerController.listCities);
router.get("/profile", OrganizerController.getProfile);
router.get("/event", OrganizerController.listEvents);
router.post("/event", validate(eventCreateSchema), OrganizerController.createEvent);
router.get("/event/:id", requireNumericId, OrganizerController.getEvent);
router.patch("/event/:id", requireNumericId, validate(eventUpdateSchema), OrganizerController.updateEvent);
router.delete("/event/:id", requireNumericId, OrganizerController.deleteEvent);
router.post("/event/:id/submit", requireNumericId, OrganizerController.submitEvent);

// Verification documents
router.get("/event/:id/documents", requireNumericId, OrganizerController.listEventDocuments);
router.put("/event/:id/documents/:type", requireNumericId, uploadDocuments(["file"]), OrganizerController.uploadEventDocument);
// Banner dan poster (gambar publik untuk web dan app)
router.put("/event/:id/images/:kind", requireNumericId, uploadDocuments(["file"]), OrganizerController.uploadEventImage);

// Tickets and sales monitoring
router.get("/event/:id/tickets", requireNumericId, OrganizerController.listTickets);
router.get("/event/:id/sales", requireNumericId, OrganizerController.getSales);
router.get("/dashboard/charts", AnalyticsController.getOrganizerCharts);
router.get("/finance", OrganizerController.getFinance);
router.get("/tickets/:id", requireNumericId, OrganizerController.getTicket);
router.post("/tickets", validate(ticketCreateSchema), OrganizerController.createTicket);
router.patch("/tickets/:id", requireNumericId, validate(ticketUpdateSchema), OrganizerController.updateTicket);
router.delete("/tickets/:id", requireNumericId, OrganizerController.deleteTicket);

// Promotions (event vouchers)
router.get("/vouchers", OrganizerController.listVouchers);
router.post("/vouchers", validate(voucherCreateSchema), OrganizerController.createVoucher);
router.patch("/vouchers/:id", requireNumericId, validate(voucherUpdateSchema), OrganizerController.updateVoucher);
router.delete("/vouchers/:id", requireNumericId, OrganizerController.deleteVoucher);

// Team (role guard: viewer read-only, team changes owner/admin only)
router.get("/team", OrganizerController.listTeam);
router.post("/team", validate(memberCreateSchema), OrganizerController.addMember);
router.patch("/team/:id", requireNumericId, validate(memberUpdateSchema), OrganizerController.updateMember);
router.post("/team/:id/reset-password", requireNumericId, OrganizerController.resetMemberPassword);
router.delete("/team/:id", requireNumericId, OrganizerController.removeMember);

export default router;
