import { z } from "zod";
import { paginationSchema } from "../../utils/validation.js";

export const adminEventQuerySchema = paginationSchema.extend({
  search: z.string().trim().min(1).max(255).optional(),
  status: z.enum(["draft", "pending_review", "published", "rejected", "ongoing", "completed", "cancelled"]).optional(),
});

export const userQuerySchema = paginationSchema.extend({
  search: z.string().trim().min(1).max(255).optional(),
  role: z.string().trim().min(1).max(100).optional(),
  is_active: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
});

export const organizerQuerySchema = paginationSchema.extend({
  search: z.string().trim().min(1).max(255).optional(),
  status: z.enum(["pending", "verified", "rejected", "suspended"]).optional(),
});

export const transactionLogQuerySchema = paginationSchema.extend({
  status: z.enum(["pending", "paid", "expired", "cancelled", "refunded"]).optional(),
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional(),
});

export const eventQuerySchema = paginationSchema.extend({
  status: z.enum(["draft", "pending_review", "published", "rejected", "ongoing", "completed", "cancelled"]).optional(),
  search: z.string().trim().min(1).max(255).optional(),
});

export const eventRejectSchema = z.object({
  reason: z.string().trim().min(10, "Alasan minimal 10 karakter").max(1000),
});

export const userStatusSchema = z.object({ is_active: z.boolean() });
export const organizerStatusSchema = z.object({
  status: z.enum(["pending", "verified", "rejected", "suspended"]),
});
