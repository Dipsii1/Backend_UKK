import { z } from "zod";
import { paginationSchema } from "../../utils/validation.js";
import type { MasterResource } from "./master-data.types.js";

const id = z.coerce.bigint().positive();
const name = z.string().trim().min(2).max(100);
const code = z.string().trim().min(1).max(20).nullish();
const url = z.string().trim().url().max(2048);

export const masterQuerySchema = paginationSchema.extend({
  search: z.string().trim().min(1).max(255).optional(),
  country_id: id.optional(),
  province_id: id.optional(),
  city_id: id.optional(),
});

const createSchemas = {
  categories: z.object({ name }),
  tags: z.object({ name }),
  countries: z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,3}$/, "Kode negara 2-3 huruf"), name }),
  provinces: z.object({ country_id: id, code, name }),
  cities: z.object({ province_id: id, code, name }),
  venues: z.object({
    city_id: id,
    name,
    address: z.string().trim().max(500).nullish(),
    image: url.nullish(),
    latitude: z.coerce.number().min(-90).max(90).nullish(),
    longitude: z.coerce.number().min(-180).max(180).nullish(),
    google_maps_url: url.nullish(),
    capacity: z.coerce.number().int().positive().nullish(),
    is_active: z.boolean().optional(),
  }),
  // shortcut: gambar banner berupa URL; pakai unggah Cloudinary bila admin butuh upload langsung.
  banners: z.object({
    title: z.string().trim().max(150).nullish(),
    image: url,
    url: url.nullish(),
    is_active: z.boolean().optional(),
    sort_order: z.coerce.number().int().min(0).optional(),
  }),
} satisfies Record<MasterResource, z.ZodObject<z.ZodRawShape>>;

export const masterCreateSchema = (resource: MasterResource) => createSchemas[resource];

export const masterUpdateSchema = (resource: MasterResource) =>
  (createSchemas[resource] as z.ZodObject<z.ZodRawShape>)
    .partial()
    .refine((body: object) => Object.keys(body).length > 0, "Minimal satu kolom diubah");
