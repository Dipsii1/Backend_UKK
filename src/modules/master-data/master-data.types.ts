export const MASTER_RESOURCES = ["categories", "tags", "countries", "provinces", "cities", "venues", "banners"] as const;

export type MasterResource = (typeof MASTER_RESOURCES)[number];

export const MASTER_LABELS: Record<MasterResource, string> = {
  categories: "Kategori",
  tags: "Tag",
  countries: "Negara",
  provinces: "Provinsi",
  cities: "Kota",
  venues: "Venue",
  banners: "Banner",
};

export type MasterQuery = {
  page: number;
  limit: number;
  search?: string;
  country_id?: bigint;
  province_id?: bigint;
  city_id?: bigint;
};

export type MasterInput = Record<string, unknown> & { name?: string };
