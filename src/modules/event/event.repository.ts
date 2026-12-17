import { documentStorage } from "../../utils/document-storage.js";
import { prisma } from "../../lib/prisma.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { EventQuery, EventListResult, EventDetail, EventFilterOptions } from "./event.types.js";
import { formatRupiah, toNumber } from "../../utils/currency.js";

export class EventRepository {
  async findAll(params: EventQuery): Promise<EventListResult> {
    const { page, limit, search, location, date, category, min_price, max_price, upcoming } = params;
    const skip = (page - 1) * limit;

    const where: Prisma.eventsWhereInput = {
      status: "published",
      is_published: true,
    };

    // ?upcoming=true menyembunyikan acara yang jam mulainya sudah lewat.
    // Dipasang di AND supaya tidak menimpa filter ?date= pada field start_at yang sama.
    if (upcoming) where.AND = [{ start_at: { gte: new Date() } }];

    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { summary: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ];
    }

    if (location) {
      where.venue = {
        city: {
          OR: [
            { name: { contains: location, mode: "insensitive" } },
            { province: { name: { contains: location, mode: "insensitive" } } },
          ],
        },
      };
    }

    if (date) {
      // Tanggal dibaca sebagai hari kalender WIB (UTC+7), bukan UTC.
      const start = new Date(`${date}T00:00:00.000+07:00`);
      const end = new Date(`${date}T23:59:59.999+07:00`);
      where.start_at = { gte: start, lte: end };
    }

    if (category) {
      where.category = {
        OR: [
          { slug: { equals: category, mode: "insensitive" } },
          { name: { contains: category, mode: "insensitive" } },
        ],
      };
    }

    if (min_price !== undefined || max_price !== undefined) {
      const priceFilter: Prisma.DecimalFilter = {};
      if (min_price !== undefined) priceFilter.gte = min_price;
      if (max_price !== undefined) priceFilter.lte = max_price;
      where.ticketTypes = { some: { price: priceFilter } };
    }

    const [events, total] = await prisma.$transaction([
      prisma.events.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ is_featured: "desc" }, { start_at: "asc" }],
        select: {
          id: true,
          public_id: true,
          title: true,
          slug: true,
          summary: true,
          banner: true,
          thumbnail: true,
          start_at: true,
          end_at: true,
          is_featured: true,
          created_at: true,
          category: { select: { id: true, public_id: true, name: true, slug: true } },
          venue: {
            select: {
              id: true,
              public_id: true,
              name: true,
              slug: true,
              address: true,
              city: {
                select: {
                  id: true,
                  name: true,
                  province: { select: { id: true, name: true } },
                },
              },
            },
          },
          ticketTypes: {
            select: {
              id: true,
              public_id: true,
              name: true,
              description: true,
              price: true,
              quota: true,
              sold: true,
              max_purchase: true,
              wave: true,
              sale_start_at: true,
              sale_end_at: true,
              status: true,
            },
            where: { status: { not: "inactive" } },
            orderBy: [{ wave: "asc" }, { price: "asc" }],
          },
        },
      }),
      prisma.events.count({ where }),
    ]);

    return {
      data: events.map((event) => ({
        ...event,
        ticketTypes: (event.ticketTypes ?? []).map((t) => ({
          ...t,
          price: toNumber(t.price),
          price_formatted: formatRupiah(t.price),
        })),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findFilterOptions(): Promise<EventFilterOptions> {
    const visibleEvents: Prisma.eventsWhereInput = {
      status: "published",
      is_published: true,
      start_at: { gte: new Date() },
    };
    const [categories, cities] = await Promise.all([
      prisma.event_categories.findMany({
        where: { events: { some: visibleEvents } },
        select: { id: true, public_id: true, name: true, slug: true },
        orderBy: { name: "asc" },
      }),
      prisma.cities.findMany({
        where: { venues: { some: { events: { some: visibleEvents } } } },
        select: { name: true },
        distinct: ["name"],
        orderBy: { name: "asc" },
      }),
    ]);
    return { categories, cities: cities.map(({ name }) => name) };
  }

  async findById(id: bigint): Promise<EventDetail | null> {
    const event = await prisma.events.findFirst({
      where: { id, status: "published", is_published: true },
      select: {
        id: true,
        public_id: true,
        title: true,
        slug: true,
        summary: true,
        description: true,
        banner: true,
        thumbnail: true,
        poster: true,
        minimum_age: true,
        dress_code: true,
        gate_open_at: true,
        start_at: true,
        end_at: true,
        sales_start_at: true,
        sales_end_at: true,
        status: true,
        is_featured: true,
        is_published: true,
        created_at: true,
        updated_at: true,
        category: { select: { id: true, public_id: true, name: true, slug: true } },
        venue: {
          select: {
            id: true,
            public_id: true,
            name: true,
            slug: true,
            image: true,
            address: true,
            latitude: true,
            longitude: true,
            google_maps_url: true,
            capacity: true,
            is_active: true,
            city: {
              select: {
                id: true,
                code: true,
                name: true,
                province: {
                  select: {
                    id: true,
                    code: true,
                    name: true,
                  },
                },
              },
            },
          },
        },
        documents: { where: { type: "seat_map" }, select: { storage_key: true, format: true }, take: 1 },
        ticketTypes: {
          select: {
            id: true,
            public_id: true,
            name: true,
            description: true,
            price: true,
            quota: true,
            sold: true,
            max_purchase: true,
            wave: true,
            sale_start_at: true,
            sale_end_at: true,
            status: true,
            created_at: true,
            updated_at: true,
          },
          where: { status: { not: "inactive" } },
          orderBy: [{ wave: "asc" }, { price: "asc" }],
        },
      },
    });

    if (!event) return null;
    const { documents, ...rest } = event;
    // Gambar denah (tanpa kursi interaktif) dikirim sebagai signed URL berumur pendek.
    const seatMapImage = documents[0] ? documentStorage.signedUrl(documents[0].storage_key, documents[0].format) : null;

    return {
      ...rest,
      seat_map_image: seatMapImage,
      venue: {
        ...event.venue,
        latitude: toNumber(event.venue.latitude),
        longitude: toNumber(event.venue.longitude),
      },
      ticketTypes: event.ticketTypes.map((t) => ({
        ...t,
        price: toNumber(t.price),
        price_formatted: formatRupiah(t.price),
      })),
    } as EventDetail;
  }
}
