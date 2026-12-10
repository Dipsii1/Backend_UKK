const auth = [{ bearerAuth: [] }];
const ok = (description: string) => ({ description, content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean", example: true }, code: { type: "string", example: "OK" }, status: { type: "integer", example: 200 }, message: { type: "string" }, data: {} } } } } });
const id = { name: "id", in: "path", required: true, schema: { type: "string", example: "1" } };
const str = (max: number) => ({ type: "string", maxLength: max });
const nullable = (schema: object) => ({ ...schema, nullable: true });
const query = (name: string, schema: object) => ({ name, in: "query", schema });
const listParams = [query("page", { type: "integer", minimum: 1 }), query("limit", { type: "integer", minimum: 1, maximum: 100 }), query("search", { type: "string" })];

// Field body per resource; update memakai field yang sama, semuanya opsional (minimal satu).
const resources = {
  categories: { label: "kategori event", required: ["name"], properties: { name: str(100) }, filter: null },
  tags: { label: "tag event", required: ["name"], properties: { name: str(100) }, filter: null },
  countries: { label: "negara", required: ["code", "name"], properties: { code: { type: "string", example: "ID", pattern: "^[A-Z]{2,3}$" }, name: str(100) }, filter: null },
  provinces: { label: "provinsi", required: ["country_id", "name"], properties: { country_id: { type: "string" }, code: nullable(str(20)), name: str(100) }, filter: "country_id" },
  cities: { label: "kota", required: ["province_id", "name"], properties: { province_id: { type: "string" }, code: nullable(str(20)), name: str(100) }, filter: "province_id" },
  venues: { label: "venue", required: ["city_id", "name"], properties: { city_id: { type: "string" }, name: str(100), address: nullable(str(500)), image: nullable({ type: "string", format: "uri" }), latitude: nullable({ type: "number" }), longitude: nullable({ type: "number" }), google_maps_url: nullable({ type: "string", format: "uri" }), capacity: nullable({ type: "integer", minimum: 1 }), is_active: { type: "boolean" } }, filter: "city_id" },
  banners: { label: "banner promo", required: ["image"], properties: { title: nullable(str(150)), image: { type: "string", format: "uri" }, url: nullable({ type: "string", format: "uri" }), is_active: { type: "boolean" }, sort_order: { type: "integer", minimum: 0 } }, filter: null },
} as const;

const body = (required: readonly string[], properties: object) => ({ required: true, content: { "application/json": { schema: { type: "object", required, properties } } } });

export const masterDataPaths = {
  ...Object.fromEntries(Object.entries(resources).flatMap(([name, r]) => [
    [`/admin/${name}`, {
      get: { tags: ["Master data"], security: auth, summary: `Daftar ${r.label}`, parameters: r.filter ? [...listParams, query(r.filter, { type: "string" })] : listParams, responses: { "200": ok(`Daftar ${r.label} dengan pagination`), "403": ok("Khusus admin") } },
      post: { tags: ["Master data"], security: auth, summary: `Tambah ${r.label}`, requestBody: body(r.required, r.properties), responses: { "201": ok(`${r.label} dibuat`), "400": ok("Validasi gagal"), "409": ok("Nama/kode/slug sudah dipakai atau relasi tidak ditemukan") } },
    }],
    [`/admin/${name}/{id}`, {
      patch: { tags: ["Master data"], security: auth, summary: `Ubah ${r.label}`, parameters: [id], requestBody: body([], r.properties), responses: { "200": ok(`${r.label} diperbarui`), "400": ok("Validasi gagal"), "404": ok("Data tidak ditemukan"), "409": ok("Nama/kode/slug sudah dipakai") } },
      delete: { tags: ["Master data"], security: auth, summary: `Hapus ${r.label}`, parameters: [id], responses: { "200": ok(`${r.label} dihapus`), "404": ok("Data tidak ditemukan"), "409": ok("Data masih dipakai data lain") } },
    }],
  ])),
  "/banners": { get: { tags: ["Master data"], summary: "Banner aktif untuk home app (publik), urut sort_order", responses: { "200": ok("Daftar banner aktif") } } },
};
