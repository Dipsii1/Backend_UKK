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

export const voucherQuerySchema = paginationSchema.extend({
  search: z.string().trim().min(1).max(32).optional(),
  is_active: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
});

export const platformVoucherCreateSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,32}$/, "Kode 3-32 huruf, angka, - atau _"),
  discount_type: z.enum(["percentage", "fixed"]),
  discount_value: z.coerce.number().positive(),
  max_discount: z.coerce.number().positive().nullish(),
  quota: z.coerce.number().int().positive().nullish(),
  start_at: z.coerce.date().nullish(),
  end_at: z.coerce.date().nullish(),
});

export const platformVoucherUpdateSchema = z.object({ is_active: z.boolean() });

export const auditLogQuerySchema = paginationSchema.extend({
  action: z.enum(["create", "update", "delete"]).optional(),
  table_name: z.string().trim().min(1).max(100).optional(),
  user_id: z.coerce.bigint().positive().optional(),
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional(),
});

export const activityLogQuerySchema = paginationSchema.extend({
  user_id: z.coerce.bigint().positive().optional(),
});
