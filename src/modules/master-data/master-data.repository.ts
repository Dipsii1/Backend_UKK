import { prisma } from "../../lib/prisma.js";
import type { MasterInput, MasterQuery, MasterResource } from "./master-data.types.js";

// Delegate Prisma tiap tabel punya bentuk sama; tipe dipersempit agar bisa dipakai generik.
type Delegate = {
  findMany(args: object): Promise<unknown[]>;
  findUnique(args: object): Promise<unknown | null>;
  count(args: object): Promise<number>;
  create(args: object): Promise<unknown>;
  update(args: object): Promise<unknown>;
  delete(args: object): Promise<unknown>;
};

type Config = {
  delegate: () => Delegate;
  search: string[];
  parent?: "country_id" | "province_id" | "city_id";
  include?: object;
  orderBy: object;
};

const configs: Record<MasterResource, Config> = {
  categories: {
    delegate: () => prisma.event_categories as unknown as Delegate,
    search: ["name"],
    include: { _count: { select: { events: true } } },
    orderBy: { name: "asc" },
  },
  tags: {
    delegate: () => prisma.tags as unknown as Delegate,
    search: ["name"],
    include: { _count: { select: { eventTags: true } } },
    orderBy: { name: "asc" },
  },
  countries: {
    delegate: () => prisma.countries as unknown as Delegate,
    search: ["name", "code"],
    include: { _count: { select: { provinces: true } } },
    orderBy: { name: "asc" },
  },
  provinces: {
    delegate: () => prisma.provinces as unknown as Delegate,
    search: ["name"],
    parent: "country_id",
    include: { country: { select: { id: true, name: true } }, _count: { select: { cities: true } } },
    orderBy: { name: "asc" },
  },
  cities: {
    delegate: () => prisma.cities as unknown as Delegate,
    search: ["name"],
    parent: "province_id",
    include: { province: { select: { id: true, name: true } }, _count: { select: { venues: true } } },
    orderBy: { name: "asc" },
  },
  venues: {
    delegate: () => prisma.venues as unknown as Delegate,
    search: ["name", "address"],
    parent: "city_id",
    include: { city: { select: { id: true, name: true } }, _count: { select: { events: true } } },
    orderBy: { name: "asc" },
  },
  banners: {
    delegate: () => prisma.banners as unknown as Delegate,
    search: ["title"],
    orderBy: [{ sort_order: "asc" }, { created_at: "desc" }],
  },
};

export class MasterDataRepository {
  async findMany(resource: MasterResource, filters: MasterQuery) {
    const config = configs[resource];
    const where = {
      ...(config.parent && filters[config.parent] ? { [config.parent]: filters[config.parent] } : {}),
      ...(filters.search
        ? { OR: config.search.map((field) => ({ [field]: { contains: filters.search, mode: "insensitive" } })) }
        : {}),
    };

    const [data, total] = await prisma.$transaction([
      config.delegate().findMany({
        where,
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        orderBy: config.orderBy,
        ...(config.include ? { include: config.include } : {}),
      }) as never,
      config.delegate().count({ where }) as never,
    ]);

    return { data: data as unknown[], total: total as number };
  }

  async findById(resource: MasterResource, id: bigint) {
    return configs[resource].delegate().findUnique({ where: { id } });
  }

  async create(resource: MasterResource, data: MasterInput) {
    return configs[resource].delegate().create({ data });
  }

  async update(resource: MasterResource, id: bigint, data: MasterInput) {
    return configs[resource].delegate().update({ where: { id }, data });
  }

  async delete(resource: MasterResource, id: bigint) {
    await configs[resource].delegate().delete({ where: { id } });
  }

  async findActiveBanners() {
    return prisma.banners.findMany({
      where: { is_active: true },
      orderBy: [{ sort_order: "asc" }, { created_at: "desc" }],
      select: { id: true, public_id: true, title: true, image: true, url: true, sort_order: true },
    });
  }
}
