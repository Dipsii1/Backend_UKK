import { z } from "zod";
import { EVENT_DOCUMENT_TYPES, EVENT_IMAGE_KINDS } from "../../utils/document-storage.js";
import { TEAM_ROLE_KEYS } from "../../utils/organizer-access.js";

const optionalString = z.string().trim().min(1).optional();
const optionalDate = z.coerce.date().optional();

export const venueCreateInlineSchema = z.object({
  name: z.string().trim().min(1).max(255),
  address: optionalString,
  city_id: z.coerce.bigint().positive(),
});

const baseEventSchema = z.object({
  category_id: z.coerce.bigint().positive(),
  venue_id: z.coerce.bigint().positive().optional(),
  venue: venueCreateInlineSchema.optional(),
  title: z.string().trim().min(1).max(255),
  slug: z.string().trim().min(1).max(255).optional(),
  summary: optionalString,
  description: optionalString,
  banner: z.string().url().optional(),
  thumbnail: z.string().url().optional(),
  poster: z.string().url().optional(),
  minimum_age: z.coerce.number().int().nonnegative().optional(),
  dress_code: optionalString,
  gate_open_at: optionalDate,
  start_at: z.coerce.date(),
  end_at: z.coerce.date(),
  sales_start_at: optionalDate,
  sales_end_at: optionalDate,
});

export const eventCreateSchema = baseEventSchema.refine(
  (data) => data.venue_id !== undefined || data.venue !== undefined,
  {
    message: "Venue wajib diisi (venue_id atau detail venue)",
    path: ["venue"],
  }
);

export const eventUpdateSchema = baseEventSchema.partial();

export const ticketCreateSchema = z.object({
  event_id: z.coerce.bigint().positive(),
  name: z.string().trim().min(1).max(255),
  description: optionalString,
  price: z.coerce.number().int("Harga dalam rupiah utuh").nonnegative(),
  quota: z.coerce.number().int().nonnegative(),
  max_purchase: z.coerce.number().int().positive().max(100).optional(),
  wave: z.coerce.number().int().positive().max(100).optional(),
  sale_start_at: optionalDate,
  sale_end_at: optionalDate,
  status: z.enum(["active", "sold_out", "inactive"]).optional(),
});

export const ticketUpdateSchema = ticketCreateSchema.omit({ event_id: true }).partial();

export const eventDocumentParamsSchema = z.object({
  type: z.enum(EVENT_DOCUMENT_TYPES),
});

export const eventImageParamsSchema = z.object({
  kind: z.enum(EVENT_IMAGE_KINDS),
});

export const voucherCreateSchema = z.object({
  event_id: z.coerce.bigint().positive(),
  ticket_type_id: z.coerce.bigint().positive().nullish(),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,32}$/, "Kode 3-32 huruf, angka, - atau _"),
  discount_type: z.enum(["percentage", "fixed"]),
  discount_value: z.coerce.number().positive(),
  max_discount: z.coerce.number().positive().nullish(),
  quota: z.coerce.number().int().positive().nullish(),
  start_at: z.coerce.date().nullish(),
  end_at: z.coerce.date().nullish(),
});

export const voucherUpdateSchema = z.object({ is_active: z.boolean() });

const memberRole = z.enum(TEAM_ROLE_KEYS);

export const memberCreateSchema = z.object({
  email: z.string().trim().email().max(255),
  full_name: z.string().trim().min(1).max(255),
  role: memberRole,
});

export const memberUpdateSchema = z.object({ role: memberRole });
