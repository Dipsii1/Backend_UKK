import "dotenv/config";
import bcrypt from "bcrypt";
import { createHash, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type EventStatus, type OrganizerMemberRole } from "../src/generated/prisma/client.js";
import { documentStorage, imageStorage, type DocumentFile } from "../src/utils/document-storage.js";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const PASSWORD = "12345678";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = Date.now();
const at = (days: number, hours = 0) => new Date(now + days * DAY + hours * HOUR);
// Tanggal relatif hari ini pada jam tertentu WIB (UTC+7).
const wib = (days: number, hour: number) => {
  const today = new Date();
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, hour - 7));
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const img = (key: string, width: number, height: number) => `https://picsum.photos/seed/${key}/${width}/${height}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// PRNG deterministik agar hasil seed sama setiap dijalankan.
let rngState = 2026;
const rand = () => {
  rngState = (rngState * 1664525 + 1013904223) % 4294967296;
  return rngState / 4294967296;
};
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

// ── Foto artis & event lari (Wikimedia Commons, lisensi bebas) ─
type Photo = { url: string; credit: string };
const COMMONS = "https://upload.wikimedia.org/wikipedia/commons";
const photo = (path: string, credit: string): Photo => ({ url: `${COMMONS}/${path}`, credit: `Foto: Wikimedia Commons, ${credit}` });
const PHOTOS = {
  hindia: photo("9/97/Daniel_Baskara_Putra_%28Hindia%29.jpg", "CC BY-SA 4.0"),
  realityClub: photo("thumb/9/9f/Reality_Club_in_Manila.jpg/1280px-Reality_Club_in_Manila.jpg", "CC BY-SA 4.0"),
  nadinStage: photo("0/03/Nadin_Amizah_Performs_at_Jakarta_International_Jazz_Java_Festival_2020.jpg", "Public domain"),
  nadinConcert: photo("1/16/Konser_Nadin_Amizah.jpg", "CC0"),
  tulusStage: photo("f/f7/Tulus_Performs_at_Jakarta_International_Jazz_Java_Festival_2020.jpg", "Public domain"),
  tulus: photo("a/a0/Tulus.jpg", "CC BY-SA 4.0"),
  sheila: photo("thumb/a/a1/Sheila_on_7.jpg/1920px-Sheila_on_7.jpg", "CC BY 2.0"),
  sheilaDuta: photo("d/d5/Duta_Sheila_On_7%2C_2018.jpg", "CC BY-SA 4.0"),
  sheilaLive: photo(
    "thumb/d/df/Sheila_On_7%2C_Oni_Krisnerwinto_dan_SMM_11_Yogyakarta_-_Econostra.jpg/1280px-Sheila_On_7%2C_Oni_Krisnerwinto_dan_SMM_11_Yogyakarta_-_Econostra.jpg",
    "CC BY 2.0",
  ),
  bernadyaFest: photo("d/da/Bernadya%2C_Doeta_Festival_2024_Tangerang_02.jpg", "Public domain"),
  bernadyaPortrait: photo("b/b3/Bernadya%2C_Enchoria_2025_Universitas_Bunda_Mulia_01.jpg", "Public domain"),
  bernadyaStage: photo("0/02/Bernadya%2C_Enchoria_2025_Universitas_Bunda_Mulia_02.jpg", "Public domain"),
  barasuara: photo("thumb/3/3e/Barasuara_at_Synchronize_Fest%2C_October_2025.jpg/1280px-Barasuara_at_Synchronize_Fest%2C_October_2025.jpg", "CC BY-SA 4.0"),
  barasuaraCampus: photo("thumb/6/6d/Konser_barasuara_di_universitas_sumatera_utara.jpg/1280px-Konser_barasuara_di_universitas_sumatera_utara.jpg", "CC0"),
  barasuaraGerald: photo(
    "thumb/2/23/Gerald_Situmorang_-_Barasuara_-_Soundsation_Averland_2015_Deep_Forest.jpg/1280px-Gerald_Situmorang_-_Barasuara_-_Soundsation_Averland_2015_Deep_Forest.jpg",
    "CC BY 2.0",
  ),
  kuntoAjiFest: photo("1/1d/Kunto_Aji-Urup_Festival_2026.jpg", "CC BY-SA 4.0"),
  kuntoAji: photo("c/ca/Kunto_Aji_in_2017.png", "CC BY 3.0"),
  dewa19: photo("1/1e/Dewa_19.jpg", "CC BY 2.0"),
  dewa19Montage: photo("2/25/Dewa_19_montage.jpg", "CC BY-SA 3.0"),
  dewa19Andra: photo("f/fb/Andra_of_Dewa_19.jpg", "CC BY 2.0"),
  jakartaMarathon: photo("thumb/6/66/Peserta_Jakarta_International_Marathon_2024.jpg/1280px-Peserta_Jakarta_International_Marathon_2024.jpg", "CC BY-SA 4.0"),
  merdekaRun: photo("c/cf/Merdeka_Run_2026.jpg", "Public domain"),
  merdekaRun8k: photo("2/25/Merdeka_Run_8.0K.jpg", "Public domain"),
  merdekaRunDrone: photo("c/c0/Atraksi_Drone_pada_Merdeka_Run.jpg", "Public domain"),
};

// Wikimedia membatasi hotlink (HTTP 429), jadi foto diunduh sekali lalu disimpan publik di Cloudinary.
// Bila unduh/upload gagal, URL Wikimedia asli tetap dipakai.
let storageReady = true;
const hosted = new Map<string, string>();
async function hostPhotos(photos: Photo[]) {
  for (const { url } of photos) {
    if (hosted.has(url) || !storageReady) continue;
    try {
      let buffer: Buffer | undefined;
      for (let attempt = 1; attempt <= 5 && !buffer; attempt++) {
        const response = await fetch(url, { headers: { "User-Agent": "ukk-2026-seed/1.0 (development seeder)" } });
        if (response.ok) buffer = Buffer.from(await response.arrayBuffer());
        else if (response.status === 429) await sleep(attempt * 5000);
        else throw new Error(`HTTP ${response.status}`);
      }
      if (!buffer) throw new Error("HTTP 429");
      const name = decodeURIComponent(url.split("/").pop()!);
      hosted.set(url, await imageStorage.upload({ buffer, originalname: name, mimetype: "image/jpeg", size: buffer.length }, `seed/${hash(url).slice(0, 16)}`));
      await sleep(1500);
    } catch (error) {
      const message = (error as Error).message;
      if (message.includes("belum dikonfigurasi")) storageReady = false;
      console.warn(`Foto tetap memakai URL Wikimedia (${message}): ${url}`);
    }
  }
}
const src = (p: Photo) => hosted.get(p.url) ?? p.url;

// ── Berkas verifikasi (Cloudinary private) ────────────────────
const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
let docFile = { buffer: PNG_1PX, mime: "image/png", ext: "png" };

async function loadDocumentSample() {
  try {
    const response = await fetch(`${img("ukk-document", 600, 800)}?grayscale`);
    if (response.ok) docFile = { buffer: Buffer.from(await response.arrayBuffer()), mime: "image/jpeg", ext: "jpg" };
  } catch {
    // Pakai PNG 1px bila tidak ada koneksi ke picsum.
  }
}

// Bila Cloudinary tidak tersedia, berkas dilewati agar data lain tetap ter-seed.
async function uploadDocuments<T extends string>(types: readonly T[], folder: string) {
  if (!storageReady) return [];
  const files = types.map((type): [T, DocumentFile] => [
    type,
    { buffer: docFile.buffer, originalname: `${type}.${docFile.ext}`, mimetype: docFile.mime, size: docFile.buffer.length },
  ]);
  try {
    return await documentStorage.uploadAll(files, folder);
  } catch (error) {
    storageReady = false;
    console.warn(`Upload berkas ke Cloudinary dilewati: ${(error as Error).message}`);
    return [];
  }
}

async function main() {
  const password = await bcrypt.hash(PASSWORD, 10);
  await loadDocumentSample();
  await hostPhotos(Object.values(PHOTOS));

  // ── Master data ─────────────────────────────────────────────
  const [adminRole, organizerRole, buyerRole] = await Promise.all(
    ["admin", "organizer", "buyer"].map((name) => prisma.roles.create({ data: { name } })),
  );

  const indonesia = await prisma.countries.create({ data: { code: "ID", name: "Indonesia" } });
  const regions = [
    ["31", "DKI Jakarta", [["3171", "Jakarta Selatan"], ["3173", "Jakarta Pusat"], ["3172", "Jakarta Utara"]]],
    ["32", "Jawa Barat", [["3273", "Bandung"], ["3275", "Bekasi"]]],
    ["33", "Jawa Tengah", [["3374", "Semarang"], ["3372", "Surakarta"]]],
    ["34", "DI Yogyakarta", [["3471", "Yogyakarta"], ["3404", "Sleman"]]],
    ["35", "Jawa Timur", [["3578", "Surabaya"], ["3573", "Malang"]]],
    ["51", "Bali", [["5171", "Denpasar"], ["5103", "Badung"]]],
  ] as const;
  const cities: Record<string, { id: bigint; province_id: bigint; name: string }> = {};
  for (const [code, name, cityList] of regions) {
    const province = await prisma.provinces.create({
      data: {
        country_id: indonesia.id,
        code,
        name,
        cities: { create: cityList.map(([cityCode, cityName]) => ({ code: cityCode, name: cityName })) },
      },
      include: { cities: true },
    });
    for (const city of province.cities) cities[city.name] = city;
  }

  // ── Users ───────────────────────────────────────────────────
  type City = (typeof cities)[string];
  const createUser = (
    email: string,
    roleId: bigint,
    fullName: string,
    extra: { phone?: string; gender?: "male" | "female"; city?: City; createdAt?: Date; verified?: boolean; active?: boolean } = {},
  ) =>
    prisma.users.create({
      data: {
        email,
        password,
        role_id: roleId,
        email_verified: extra.verified ?? true,
        is_active: extra.active ?? true,
        created_at: extra.createdAt,
        userProfiles: {
          create: {
            full_name: fullName,
            phone: extra.phone,
            gender: extra.gender,
            birth_date: new Date(`${int(1985, 2005)}-0${int(1, 9)}-1${int(0, 9)}`),
            avatar: img(`avatar-${email}`, 300, 300),
            province_id: extra.city?.province_id,
            city_id: extra.city?.id,
            address: extra.city ? `Jl. Merdeka No. ${int(1, 200)}, ${extra.city.name}` : undefined,
          },
        },
      },
    });

  const admin = await createUser("admin@ukk.test", adminRole.id, "Admin UKK", { phone: "081200000001", gender: "male", city: cities["Jakarta Pusat"], createdAt: at(-400) });

  const organizerOwners = {
    nusantara: await createUser("organizer@ukk.test", organizerRole.id, "Rina Organizer", { phone: "081200000002", gender: "female", city: cities["Jakarta Selatan"], createdAt: at(-380) }),
    bandung: await createUser("organizer2@ukk.test", organizerRole.id, "Budi Organizer", { phone: "081200000003", gender: "male", city: cities.Bandung, createdAt: at(-5) }),
    arunika: await createUser("organizer3@ukk.test", organizerRole.id, "Made Arunika", { phone: "081200000007", gender: "male", city: cities.Denpasar, createdAt: at(-200) }),
    semarang: await createUser("organizer4@ukk.test", organizerRole.id, "Lina Organizer", { phone: "081200000008", gender: "female", city: cities.Semarang, createdAt: at(-40) }),
    malang: await createUser("organizer5@ukk.test", organizerRole.id, "Agus Organizer", { phone: "081200000009", gender: "male", city: cities.Malang, createdAt: at(-150) }),
  };

  const buyerSpecs = [
    ["buyer@ukk.test", "Andi Pembeli", "male", "Jakarta Selatan"],
    ["buyer2@ukk.test", "Siti Pembeli", "female", "Bandung"],
    ["buyer3@ukk.test", "Dewi Pembeli", "female", "Surabaya"],
    ["buyer4@ukk.test", "Rizky Pratama", "male", "Yogyakarta"],
    ["buyer5@ukk.test", "Nadia Putri", "female", "Denpasar"],
    ["buyer6@ukk.test", "Fajar Nugroho", "male", "Semarang"],
    ["buyer7@ukk.test", "Ayu Lestari", "female", "Jakarta Pusat"],
    ["buyer8@ukk.test", "Bayu Saputra", "male", "Malang"],
  ] as const;
  const buyers: Awaited<ReturnType<typeof createUser>>[] = [];
  for (const [index, [email, name, gender, city]] of buyerSpecs.entries()) {
    buyers.push(await createUser(email, buyerRole.id, name, { phone: `08130000000${index}`, gender, city: cities[city], createdAt: at(-int(20, 300)) }));
  }
  const [buyer1, buyer2] = buyers;
  const unverified = await createUser("unverified@ukk.test", buyerRole.id, "Belum Verifikasi", { verified: false, createdAt: at(-1) });
  const inactive = await createUser("inactive@ukk.test", buyerRole.id, "Akun Nonaktif", { active: false, createdAt: at(-90) });

  // ── Organizer ───────────────────────────────────────────────
  const createOrganizer = (
    owner: { id: bigint },
    data: { company_name: string; slug: string; city: string; status: "pending" | "verified" | "rejected" | "suspended"; description: string; verifiedDaysAgo?: number },
  ) =>
    prisma.organizers.create({
      data: {
        user_id: owner.id,
        company_name: data.company_name,
        slug: data.slug,
        logo: img(`logo-${data.slug}`, 300, 300),
        email: `halo@${data.slug}.test`,
        phone: `021555${int(1000, 9999)}`,
        website: `https://${data.slug}.test`,
        description: data.description,
        address: `Jl. Gatot Subroto No. ${int(1, 99)}, ${data.city}`,
        status: data.status,
        verified_at: data.verifiedDaysAgo ? at(-data.verifiedDaysAgo) : undefined,
      },
    });

  const nusantara = await createOrganizer(organizerOwners.nusantara, { company_name: "Nusantara Live", slug: "nusantara-live", city: "Jakarta Selatan", status: "verified", description: "Promotor konser musisi Indonesia skala nasional.", verifiedDaysAgo: 370 });
  const arunika = await createOrganizer(organizerOwners.arunika, { company_name: "Arunika Creative", slug: "arunika-creative", city: "Denpasar", status: "verified", description: "Penyelenggara konser dan event lari di berbagai kota.", verifiedDaysAgo: 190 });
  await createOrganizer(organizerOwners.bandung, { company_name: "Bandung Edu Event", slug: "bandung-edu-event", city: "Bandung", status: "pending", description: "Penyelenggara konser kampus." });
  await createOrganizer(organizerOwners.semarang, { company_name: "Semarang Sound", slug: "semarang-sound", city: "Semarang", status: "rejected", description: "Penyelenggara konser lokal Jawa Tengah." });
  const malang = await createOrganizer(organizerOwners.malang, { company_name: "Malang Run Club", slug: "malang-run-club", city: "Malang", status: "suspended", description: "Penyelenggara event lari.", verifiedDaysAgo: 140 });

  const organizerDocTypes = ["business_entity", "nib", "npwp", "pic_ktp"] as const;
  const allOrganizers = await prisma.organizers.findMany({ select: { id: true } });
  await Promise.all(
    allOrganizers.map(async ({ id }) => {
      const documents = await uploadDocuments(organizerDocTypes, "organizer-documents");
      if (documents.length) await prisma.organizer_documents.createMany({ data: documents.map((doc) => ({ organizer_id: id, ...doc })) });
    }),
  );

  // Anggota tim memakai data organizer pemilik.
  const createMember = async (organizerId: bigint, email: string, fullName: string, role: OrganizerMemberRole) => {
    const user = await createUser(email, organizerRole.id, fullName, { createdAt: at(-int(30, 120)) });
    await prisma.organizer_members.create({ data: { organizer_id: organizerId, user_id: user.id, role } });
    return user;
  };
  await createMember(nusantara.id, "pm@ukk.test", "Yoga Project Manager", "project_manager");
  const gateCrew = await createMember(nusantara.id, "crew@ukk.test", "Tari Front of House", "front_of_house");
  await createMember(nusantara.id, "security@ukk.test", "Joko Security", "security");
  await createMember(nusantara.id, "docs@ukk.test", "Rara Dokumentasi", "documentation");
  await createMember(arunika.id, "finance@ukk.test", "Wayan Finance", "finance_admin");
  const arunikaCrew = await createMember(arunika.id, "crew2@ukk.test", "Komang Gate", "front_of_house");

  // Token one-time disimpan sebagai hash; nilai mentah tidak dipakai lagi (sudah dikonsumsi).
  const verifiedUsers = await prisma.users.findMany({ where: { email_verified: true }, select: { id: true } });
  await prisma.email_verifications.createMany({
    data: [
      ...verifiedUsers.map((user) => ({ user_id: user.id, token: hash(randomUUID()), expired_at: at(1), verified_at: new Date() })),
      { user_id: unverified.id, token: hash(randomUUID()), expired_at: at(1) },
    ],
  });
  await prisma.password_resets.create({ data: { user_id: buyer2.id, token: hash(randomUUID()), expired_at: at(-1), used_at: at(-2) } });
  await prisma.refresh_tokens.create({ data: { user_id: buyer1.id, token: hash(randomUUID()), expired_at: at(-1), revoked_at: at(-2) } });

  // ── Kategori, tag, venue ────────────────────────────────────
  const categories: Record<string, bigint> = {};
  for (const [name, slug] of [["Musik", "musik"], ["Olahraga", "olahraga"]] as const) {
    categories[slug] = (await prisma.event_categories.create({ data: { name, slug } })).id;
  }
  const tagList = ["Konser", "Indie", "Pop", "Rock", "Outdoor", "Indoor", "Lari", "Keluarga"];
  const tags: Record<string, bigint> = {};
  for (const name of tagList) tags[name] = (await prisma.tags.create({ data: { name, slug: name.toLowerCase() } })).id;

  const venueList = [
    ["gbk", "Stadion Utama GBK", "Jakarta Pusat", "Jl. Pintu Satu Senayan, Jakarta Pusat", "-6.218335", "106.802216", 70000],
    ["istora", "Istora Senayan", "Jakarta Pusat", "Jl. Pintu Satu Senayan, Jakarta Pusat", "-6.220570", "106.803580", 7000],
    ["tennis-indoor", "Tennis Indoor Senayan", "Jakarta Pusat", "Jl. Pintu Satu Senayan, Jakarta Pusat", "-6.219020", "106.801130", 3500],
    ["monas", "Lapangan Monas", "Jakarta Pusat", "Jl. Medan Merdeka, Gambir", "-6.175392", "106.827153", 50000],
    ["sabuga", "Sabuga ITB", "Bandung", "Jl. Tamansari No. 73, Bandung", "-6.886500", "107.610400", 3000],
    ["sby-convention", "Grand City Convention Hall", "Surabaya", "Jl. Walikota Mustajab, Surabaya", "-7.262900", "112.749800", 5000],
    ["sby-balai-kota", "Taman Surya Balai Kota", "Surabaya", "Jl. Taman Surya No. 1, Surabaya", "-7.259000", "112.747000", 10000],
    ["jec", "Jogja Expo Center", "Yogyakarta", "Jl. Raya Janti, Banguntapan", "-7.798930", "110.405900", 8000],
    ["gwk", "GWK Cultural Park", "Badung", "Jl. Raya Uluwatu, Ungasan", "-8.810060", "115.167600", 15000],
  ] as const;
  const venues: Record<string, { id: bigint; name: string }> = {};
  for (const [key, name, city, address, latitude, longitude, capacity] of venueList) {
    venues[key] = await prisma.venues.create({
      data: {
        city_id: cities[city].id,
        name,
        slug: key,
        image: img(`venue-${key}`, 1200, 800),
        address,
        latitude,
        longitude,
        google_maps_url: `https://maps.google.com/?q=${latitude},${longitude}`,
        capacity,
      },
    });
  }

  // ── Events ──────────────────────────────────────────────────
  type TicketSpec = { name: string; description?: string; price: number; quota: number; max?: number; wave?: number };
  type EventSpec = {
    key: string;
    title: string;
    category: string;
    venue: string;
    organizer: { id: bigint };
    status: EventStatus;
    startDays: number;
    startHour?: number;
    hours: number;
    summary: string;
    description: string;
    tags: string[];
    banner: Photo;
    poster: Photo;
    gallery: Photo[];
    tickets: TicketSpec[];
    featured?: boolean;
    minimumAge?: number;
    live?: boolean;
    run?: boolean;
  };

  const eventSpecs: EventSpec[] = [
    {
      key: "hindia-live-in-jakarta-2027", title: "Hindia Live in Jakarta 2027", category: "musik", venue: "istora", organizer: nusantara, status: "published",
      startDays: 30, startHour: 19, hours: 4, featured: true, minimumAge: 13, tags: ["Konser", "Indie", "Indoor"],
      summary: "Konser tunggal Hindia membawakan lagu-lagu dari seluruh album.",
      description: "Baskara Putra alias Hindia kembali ke panggung Jakarta dengan konser tunggal penuh. Nikmati tata panggung dan tata cahaya baru, serta lagu-lagu favorit yang dinyanyikan bersama ribuan pendengar.",
      banner: PHOTOS.hindia, poster: PHOTOS.hindia, gallery: [PHOTOS.hindia],
      tickets: [
        { name: "Gold", description: "Kursi bernomor tribun depan", price: 1250000, quota: 36, max: 4 },
        { name: "Silver", description: "Kursi bernomor tribun belakang", price: 750000, quota: 60, max: 4 },
        { name: "Festival Presale", price: 450000, quota: 1500, max: 4, wave: 1 },
        { name: "Festival Normal", price: 550000, quota: 3000, max: 4, wave: 2 },
      ],
    },
    {
      key: "reality-club-live-in-jakarta-2027", title: "Reality Club Live in Jakarta 2027", category: "musik", venue: "tennis-indoor", organizer: nusantara, status: "published",
      startDays: 21, startHour: 19, hours: 3, featured: true, tags: ["Konser", "Indie", "Indoor"],
      summary: "Malam indie rock bersama Reality Club setelah tur Asia.",
      description: "Reality Club pulang ke Jakarta membawa energi dari tur Asia mereka. Konser berdurasi tiga jam dengan setlist lengkap dari album-album terbaik mereka.",
      banner: PHOTOS.realityClub, poster: PHOTOS.realityClub, gallery: [PHOTOS.realityClub],
      tickets: [
        { name: "Festival", price: 400000, quota: 2500, max: 4 },
        { name: "VIP", description: "Area depan panggung + merchandise", price: 900000, quota: 300, max: 2 },
      ],
    },
    {
      key: "nadin-amizah-konser-bandung-2027", title: "Nadin Amizah: Konser Bandung 2027", category: "musik", venue: "sabuga", organizer: arunika, status: "published",
      startDays: 40, startHour: 19, hours: 3, featured: true, tags: ["Konser", "Pop", "Indoor"],
      summary: "Konser intim Nadin Amizah di kota kelahirannya.",
      description: "Nadin Amizah menyapa Bandung lewat konser intim dengan aransemen akustik dan orkestra mini. Kapasitas terbatas untuk pengalaman yang lebih dekat.",
      banner: PHOTOS.nadinStage, poster: PHOTOS.nadinConcert, gallery: [PHOTOS.nadinStage, PHOTOS.nadinConcert],
      tickets: [
        { name: "Early Bird", price: 350000, quota: 500, max: 2, wave: 1 },
        { name: "Regular", price: 450000, quota: 2000, max: 4, wave: 2 },
      ],
    },
    {
      key: "tulus-live-in-surabaya-2027", title: "Tulus Live in Surabaya 2027", category: "musik", venue: "sby-convention", organizer: arunika, status: "published",
      startDays: 50, startHour: 19, hours: 3, tags: ["Konser", "Pop", "Indoor"],
      summary: "Tulus membawakan lagu-lagu hits dalam konser tunggal di Surabaya.",
      description: "Satu malam bersama Tulus di Grand City Convention Hall. Dengan band lengkap dan string section, konser ini menghadirkan lagu-lagu dari album pertama hingga terbaru.",
      banner: PHOTOS.tulusStage, poster: PHOTOS.tulus, gallery: [PHOTOS.tulusStage, PHOTOS.tulus],
      tickets: [
        { name: "Platinum", price: 1500000, quota: 200, max: 2 },
        { name: "Gold", price: 900000, quota: 800, max: 4 },
        { name: "Silver", price: 550000, quota: 2000, max: 4 },
      ],
    },
    {
      key: "sheila-on-7-live-in-jogja-2027", title: "Sheila on 7 Live in Jogja 2027", category: "musik", venue: "jec", organizer: nusantara, status: "published",
      startDays: 60, startHour: 19, hours: 4, featured: true, tags: ["Konser", "Pop", "Indoor"],
      summary: "Sheila on 7 pulang kampung ke Yogyakarta untuk konser nostalgia.",
      description: "Band legendaris asal Yogyakarta, Sheila on 7, menggelar konser nostalgia dengan lagu-lagu yang menemani beberapa generasi. Ajak teman dan keluarga untuk bernyanyi bersama.",
      banner: PHOTOS.sheila, poster: PHOTOS.sheilaDuta, gallery: [PHOTOS.sheila, PHOTOS.sheilaLive, PHOTOS.sheilaDuta],
      tickets: [
        { name: "Festival Presale", price: 350000, quota: 2000, max: 5, wave: 1 },
        { name: "Festival Normal", price: 450000, quota: 4000, max: 5, wave: 2 },
        { name: "VIP", description: "Area depan panggung", price: 1000000, quota: 500, max: 4 },
      ],
    },
    {
      key: "bernadya-live-in-bali-2027", title: "Bernadya Live in Bali 2027", category: "musik", venue: "gwk", organizer: arunika, status: "published",
      startDays: 70, startHour: 17, hours: 4, tags: ["Konser", "Pop", "Outdoor"],
      summary: "Konser sore Bernadya berlatar panorama GWK.",
      description: "Bernadya tampil di panggung terbuka GWK Cultural Park saat matahari terbenam. Datang lebih awal untuk menikmati area kuliner dan instalasi seni.",
      banner: PHOTOS.bernadyaFest, poster: PHOTOS.bernadyaPortrait, gallery: [PHOTOS.bernadyaFest, PHOTOS.bernadyaStage, PHOTOS.bernadyaPortrait],
      tickets: [
        { name: "GA", price: 400000, quota: 3000, max: 4 },
        { name: "VIP", description: "Area depan + lounge", price: 1100000, quota: 300, max: 2 },
      ],
    },
    {
      key: "barasuara-live-in-bandung-2027", title: "Barasuara Live in Bandung 2027", category: "musik", venue: "sabuga", organizer: arunika, status: "published",
      startDays: 35, startHour: 20, hours: 3, minimumAge: 15, tags: ["Konser", "Rock", "Indoor"],
      summary: "Barasuara menghentak Bandung dengan konser rock penuh energi.",
      description: "Barasuara hadir dengan formasi lengkap dan tata suara besar. Bersiaplah untuk malam penuh sing-along dan moshing yang tertib.",
      banner: PHOTOS.barasuara, poster: PHOTOS.barasuaraGerald, gallery: [PHOTOS.barasuara, PHOTOS.barasuaraCampus, PHOTOS.barasuaraGerald],
      tickets: [
        { name: "Presale", price: 250000, quota: 800, max: 4, wave: 1 },
        { name: "Normal", price: 325000, quota: 1800, max: 4, wave: 2 },
      ],
    },
    {
      key: "jakarta-night-run-2027", title: "Jakarta Night Run 2027", category: "olahraga", venue: "gbk", organizer: nusantara, status: "published",
      startDays: 25, startHour: 19, hours: 4, run: true, tags: ["Lari", "Outdoor"],
      summary: "Lari malam 5K dan 10K mengelilingi kawasan Senayan dan Sudirman.",
      description: "Rasakan sensasi berlari di jalanan Jakarta pada malam hari. Rute steril, water station setiap 2,5 km, medali finisher, dan race pack eksklusif.",
      banner: PHOTOS.jakartaMarathon, poster: PHOTOS.jakartaMarathon, gallery: [PHOTOS.jakartaMarathon],
      tickets: [
        { name: "5K", description: "Race pack + medali", price: 200000, quota: 3000, max: 2 },
        { name: "10K", description: "Race pack + medali + chip timing", price: 300000, quota: 2000, max: 2 },
      ],
    },
    {
      key: "merdeka-fun-run-2027", title: "Merdeka Fun Run 2027", category: "olahraga", venue: "monas", organizer: arunika, status: "published",
      startDays: 45, startHour: 6, hours: 4, run: true, tags: ["Lari", "Outdoor", "Keluarga"],
      summary: "Fun run 8K bertema kemerdekaan di kawasan Monas.",
      description: "Rayakan semangat kemerdekaan dengan berlari bersama ribuan pelari. Tersedia kategori 8K dan family run 2K, ditutup dengan atraksi drone dan doorprize.",
      banner: PHOTOS.merdekaRun, poster: PHOTOS.merdekaRun8k, gallery: [PHOTOS.merdekaRun, PHOTOS.merdekaRun8k, PHOTOS.merdekaRunDrone],
      tickets: [
        { name: "8K", description: "Race pack + medali", price: 180000, quota: 4000, max: 2 },
        { name: "Family Run 2K", description: "Untuk 1 dewasa + 1 anak", price: 120000, quota: 1500, max: 3 },
      ],
    },
    {
      key: "surabaya-fun-run-2026", title: "Surabaya Fun Run 2026", category: "olahraga", venue: "sby-balai-kota", organizer: nusantara, status: "published",
      startDays: 0, hours: 7, live: true, run: true, tags: ["Lari", "Outdoor", "Keluarga"],
      summary: "Lari santai 5K keliling pusat kota Surabaya (sedang berlangsung).",
      description: "Fun run 5K mengitari pusat kota Surabaya. Event sedang berlangsung sehingga alur check-in bisa langsung dicoba setelah membeli tiket.",
      banner: PHOTOS.merdekaRun8k, poster: PHOTOS.merdekaRun8k, gallery: [PHOTOS.merdekaRun8k, PHOTOS.merdekaRunDrone],
      tickets: [{ name: "Peserta 5K", price: 100000, quota: 500, max: 2 }],
    },
    {
      key: "dewa-19-reunion-concert-2027", title: "Dewa 19 Reunion Concert 2027", category: "musik", venue: "gbk", organizer: nusantara, status: "pending_review",
      startDays: 90, startHour: 19, hours: 4, tags: ["Konser", "Rock", "Outdoor"],
      summary: "Konser reuni Dewa 19 di Stadion Utama GBK.",
      description: "Dewa 19 menggelar konser reuni akbar dengan formasi vokalis lintas era. Event menunggu persetujuan admin.",
      banner: PHOTOS.dewa19, poster: PHOTOS.dewa19Montage, gallery: [PHOTOS.dewa19, PHOTOS.dewa19Andra],
      tickets: [
        { name: "Festival", price: 650000, quota: 30000, max: 5 },
        { name: "Tribun", price: 850000, quota: 20000, max: 5 },
      ],
    },
    {
      key: "kunto-aji-konser-pulih-2027", title: "Kunto Aji: Konser Pulih 2027", category: "musik", venue: "jec", organizer: arunika, status: "draft",
      startDays: 100, startHour: 19, hours: 3, tags: ["Konser", "Pop", "Indoor"],
      summary: "Konser Kunto Aji dengan tema pemulihan diri (draft).",
      description: "Konser Kunto Aji yang masih disiapkan organizer dan belum diajukan.",
      banner: PHOTOS.kuntoAjiFest, poster: PHOTOS.kuntoAji, gallery: [PHOTOS.kuntoAjiFest, PHOTOS.kuntoAji],
      tickets: [{ name: "Regular", price: 300000, quota: 2000 }],
    },
  ];

  type TicketRow = { id: bigint; name: string };
  type EventRow = { id: bigint; spec: EventSpec; tickets: TicketRow[] };
  const events: Record<string, EventRow> = {};

  for (const spec of eventSpecs) {
    const start = spec.live ? at(0, -1) : wib(spec.startDays, spec.startHour ?? 19);
    const end = spec.live ? at(0, 6) : new Date(start.getTime() + spec.hours * HOUR);
    const gateOpen = new Date(start.getTime() - (spec.live ? 1 : 2) * HOUR);
    const salesStart = at(-30);
    // Event berlangsung tetap bisa dibeli agar check-in bisa dicoba.
    const salesEnd = spec.live ? end : new Date(start.getTime() - DAY);
    const published = spec.status === "published";
    const venue = venues[spec.venue];
    const code = spec.key.toUpperCase().slice(0, 20);

    const event = await prisma.events.create({
      data: {
        organizer_id: spec.organizer.id,
        category_id: categories[spec.category],
        venue_id: venue.id,
        title: spec.title,
        slug: spec.key,
        summary: spec.summary,
        description: spec.description,
        banner: src(spec.banner),
        thumbnail: src(spec.poster),
        poster: src(spec.poster),
        minimum_age: spec.minimumAge,
        dress_code: spec.run ? "Pakaian olahraga" : undefined,
        gate_open_at: gateOpen,
        start_at: start,
        end_at: end,
        sales_start_at: salesStart,
        sales_end_at: salesEnd,
        status: spec.status,
        is_published: published,
        is_featured: spec.featured ?? false,
        approved_by: published ? admin.id : undefined,
        approved_at: published ? new Date(salesStart.getTime() - DAY) : undefined,
        created_at: new Date(salesStart.getTime() - 5 * DAY),
        images: {
          create: spec.gallery.map((p, i) => ({ image_url: src(p), alt_text: `${spec.title} (${p.credit})`, sort_order: i + 1 })),
        },
        information: {
          create: spec.run
            ? [
                { title: "Race Pack", content: "Pengambilan race pack H-2 dan H-1 di venue dengan menunjukkan e-ticket dan KTP.", sort_order: 1 },
                { title: "Fasilitas", content: "Water station, medis, toilet, penitipan barang, dan foto finisher.", sort_order: 2 },
              ]
            : [
                { title: "Fasilitas", content: "Food court, mushola, toilet, P3K, merchandise booth, dan area parkir.", sort_order: 1 },
                { title: "Akses Lokasi", content: `${venue.name} dapat dijangkau dengan transportasi umum dan taksi online.`, sort_order: 2 },
              ],
        },
        terms: {
          create: [
            { title: "Tiket", content: "Tiket yang sudah dibeli tidak dapat dikembalikan atau dipindahtangankan.", sort_order: 1 },
            spec.run
              ? { title: "Kesehatan", content: "Peserta wajib dalam kondisi sehat dan bertanggung jawab atas kondisi fisiknya.", sort_order: 2 }
              : { title: "Barang Terlarang", content: "Dilarang membawa senjata tajam, narkoba, minuman keras, dan kamera profesional.", sort_order: 2 },
            { title: "Identitas", content: "Peserta wajib membawa kartu identitas yang sesuai dengan data tiket.", sort_order: 3 },
          ],
        },
        faqs: {
          create: [
            { question: "Bagaimana cara masuk ke venue?", answer: "Tunjukkan QR e-ticket di aplikasi kepada petugas gate.", sort_order: 1 },
            { question: "Apakah ada batas usia?", answer: spec.minimumAge ? `Ya, minimal ${spec.minimumAge} tahun.` : "Tidak ada batas usia.", sort_order: 2 },
          ],
        },
        schedules: {
          create: spec.run
            ? [
                { title: "Open Gate & Pemanasan", start_at: gateOpen, end_at: start, sort_order: 1 },
                { title: "Flag Off", start_at: start, end_at: new Date(start.getTime() + 2 * HOUR), sort_order: 2 },
                { title: "Pembagian Medali & Doorprize", start_at: new Date(start.getTime() + 2 * HOUR), end_at: end, sort_order: 3 },
              ]
            : [
                { title: "Open Gate", start_at: gateOpen, end_at: start, sort_order: 1 },
                { title: "Opening Act", start_at: start, end_at: new Date(start.getTime() + HOUR), sort_order: 2 },
                { title: "Penampilan Utama", start_at: new Date(start.getTime() + HOUR), end_at: end, sort_order: 3 },
              ],
        },
        contacts: { create: [{ contact_name: `Panitia ${spec.title}`, phone: `0812${int(10000000, 99999999)}`, email: `panitia@${spec.key}.test` }] },
        socials: {
          create: [
            { platform: "instagram", url: `https://instagram.com/${spec.key.replace(/-/g, "")}` },
            { platform: "website", url: `https://${spec.key}.test` },
          ],
        },
        checkinDevices: {
          create: [
            { name: "Gate A - Scanner 1", device_code: `${code}-A1`, last_active_at: spec.live ? at(0, -1) : undefined },
            { name: "Gate B - Scanner 1", device_code: `${code}-B1`, status: spec.live ? "active" : "inactive" },
          ],
        },
        eventTags: { create: spec.tags.map((tag) => ({ tag_id: tags[tag] })) },
      },
    });

    const tickets: TicketRow[] = [];
    for (const ticket of spec.tickets) {
      const row = await prisma.ticket_types.create({
        data: {
          event_id: event.id,
          name: ticket.name,
          description: ticket.description,
          price: String(ticket.price),
          quota: ticket.quota,
          max_purchase: ticket.max ?? 5,
          wave: ticket.wave ?? 1,
          sale_start_at: salesStart,
          sale_end_at: salesEnd,
        },
      });
      tickets.push({ id: row.id, name: ticket.name });
    }
    events[spec.key] = { id: event.id, spec, tickets };
  }

  // ── Seat map Hindia (Gold & Silver bernomor) ────────────────
  const hindia = events["hindia-live-in-jakarta-2027"];
  const seatMap = await prisma.seat_maps.create({
    data: {
      event_id: hindia.id,
      width: 1200,
      height: 900,
      shapes: [
        { id: "1", type: "stage", label: "Stage", x: 400, y: 20, width: 400, height: 90, color: "#7c3aed" },
        { id: "2", type: "entrance", label: "Pintu Masuk", x: 20, y: 820, width: 120, height: 50, color: "#16a34a" },
        { id: "3", type: "exit", label: "Pintu Keluar", x: 1060, y: 820, width: 120, height: 50, color: "#dc2626" },
        { id: "4", type: "toilet", label: "Toilet", x: 1040, y: 160, width: 120, height: 80, color: "#2563eb" },
      ],
    },
  });
  const sections = [
    { ticket: hindia.tickets[0], label: "GOLD", rows: ["A", "B", "C"], perRow: 12, x: 340, y: 160, shape: "curve", rotation: 0 },
    { ticket: hindia.tickets[1], label: "SILVER-L", rows: ["D", "E", "F"], perRow: 10, x: 60, y: 420, shape: "rect", rotation: -10 },
    { ticket: hindia.tickets[1], label: "SILVER-R", rows: ["D", "E", "F"], perRow: 10, x: 680, y: 420, shape: "rect", rotation: 10 },
  ];
  for (const [index, section] of sections.entries()) {
    const created = await prisma.seat_sections.create({
      data: {
        seat_map_id: seatMap.id,
        ticket_type_id: section.ticket.id,
        label: section.label,
        x: section.x,
        y: section.y,
        width: section.perRow * 40 + 40,
        height: section.rows.length * 44 + 40,
        shape: section.shape,
        rotation: section.rotation,
        sort_order: index + 1,
      },
    });
    await prisma.seats.createMany({
      data: section.rows.flatMap((row, r) =>
        Array.from({ length: section.perRow }, (_, i) => ({
          seat_map_id: seatMap.id,
          section_id: created.id,
          ticket_type_id: section.ticket.id,
          label: `${section.label}-${row}${i + 1}`,
          row_label: row,
          seat_number: i + 1,
          x: section.x + 20 + i * 40,
          y: section.y + 20 + r * 44,
        })),
      ),
    });
  }
  await prisma.seats.update({ where: { seat_map_id_label: { seat_map_id: seatMap.id, label: "SILVER-R-F10" } }, data: { status: "blocked" } });

  // ── Berkas event ────────────────────────────────────────────
  type EventDocType = "cooperation_agreement" | "venue_permit" | "crowd_permit" | "artist_confirmation" | "liability_statement" | "seat_map";
  const fullDocs: EventDocType[] = ["cooperation_agreement", "venue_permit", "crowd_permit", "artist_confirmation", "liability_statement"];
  const eventDocSets: [string, EventDocType[]][] = [
    [hindia.spec.key, [...fullDocs, "seat_map"]],
    ["reality-club-live-in-jakarta-2027", fullDocs],
    ["sheila-on-7-live-in-jogja-2027", fullDocs],
    ["dewa-19-reunion-concert-2027", fullDocs],
    ["kunto-aji-konser-pulih-2027", ["venue_permit"]],
  ];
  await Promise.all(
    eventDocSets.map(async ([key, types]) => {
      const documents = await uploadDocuments(types, "event-documents");
      if (documents.length) await prisma.event_documents.createMany({ data: documents.map((doc) => ({ event_id: events[key].id, ...doc })) });
    }),
  );

  // ── Voucher ─────────────────────────────────────────────────
  await prisma.vouchers.create({ data: { code: "UKK2026", discount_type: "percentage", discount_value: "10", max_discount: "100000", quota: 200, start_at: at(-30), end_at: at(90) } });
  await prisma.vouchers.create({ data: { code: "HEMAT50K", discount_type: "fixed", discount_value: "50000", quota: 100, start_at: at(-30), end_at: at(60) } });
  await prisma.vouchers.create({
    data: { code: "HINDIA20", discount_type: "percentage", discount_value: "20", max_discount: "150000", quota: 50, start_at: at(-30), end_at: at(29), event_id: hindia.id },
  });
  const realityClub = events["reality-club-live-in-jakarta-2027"];
  await prisma.vouchers.create({
    data: { code: "RCVIP", discount_type: "fixed", discount_value: "100000", quota: 20, start_at: at(-30), end_at: at(20), event_id: realityClub.id, ticket_type_id: realityClub.tickets[1].id },
  });
  await prisma.vouchers.create({
    data: { code: "LARI25", discount_type: "fixed", discount_value: "25000", quota: 300, start_at: at(-30), end_at: at(44), event_id: events["merdeka-fun-run-2027"].id },
  });
  await prisma.vouchers.create({ data: { code: "AKHIRTAHUN25", discount_type: "fixed", discount_value: "25000", quota: 100, start_at: at(-400), end_at: at(-330), is_active: false } });

  // ── Notifikasi, push token, banner ──────────────────────────
  await prisma.notifications.createMany({
    data: [
      { user_id: organizerOwners.nusantara.id, title: "Event disetujui", message: "Hindia Live in Jakarta 2027 telah dipublikasikan.", type: "event", reference_type: "event", reference_id: hindia.id },
      { user_id: organizerOwners.arunika.id, title: "Event disetujui", message: "Nadin Amizah: Konser Bandung 2027 telah dipublikasikan.", type: "event", reference_type: "event", reference_id: events["nadin-amizah-konser-bandung-2027"].id },
      { user_id: admin.id, title: "Event menunggu review", message: "Dewa 19 Reunion Concert 2027 diajukan untuk review.", type: "event", reference_type: "event", reference_id: events["dewa-19-reunion-concert-2027"].id },
      { user_id: admin.id, title: "Organizer baru", message: "Bandung Edu Event menunggu verifikasi.", type: "system" },
      ...buyers.map((buyer) => ({ user_id: buyer.id, title: "Promo UKK2026", message: "Diskon 10% untuk semua event dengan kode UKK2026.", type: "system" as const })),
    ],
  });
  await prisma.push_tokens.createMany({
    data: [
      { user_id: buyer1.id, token: "ExponentPushToken[seed-buyer-device-0001]" },
      { user_id: buyer2.id, token: "ExponentPushToken[seed-buyer-device-0002]" },
      { user_id: gateCrew.id, token: "ExponentPushToken[seed-crew-device-0001]" },
    ],
  });
  await prisma.banners.createMany({
    data: [
      { title: "Hindia Live in Jakarta 2027", image: src(PHOTOS.hindia), url: `/events/${hindia.spec.key}`, sort_order: 1 },
      { title: "Reality Club Live in Jakarta 2027", image: src(PHOTOS.realityClub), url: `/events/${realityClub.spec.key}`, sort_order: 2 },
      { title: "Sheila on 7 Live in Jogja 2027", image: src(PHOTOS.sheila), url: "/events/sheila-on-7-live-in-jogja-2027", sort_order: 3 },
      { title: "Jakarta Night Run 2027", image: src(PHOTOS.jakartaMarathon), url: "/events/jakarta-night-run-2027", sort_order: 4 },
    ],
  });

  // ── Audit & activity log ────────────────────────────────────
  await prisma.audit_logs.createMany({
    data: [
      { user_id: admin.id, action: "update", table_name: "organizers", record_id: nusantara.id, old_data: { status: "pending" }, new_data: { status: "verified" }, created_at: at(-370) },
      { user_id: admin.id, action: "update", table_name: "organizers", record_id: arunika.id, old_data: { status: "pending" }, new_data: { status: "verified" }, created_at: at(-190) },
      { user_id: admin.id, action: "update", table_name: "organizers", record_id: malang.id, old_data: { status: "verified" }, new_data: { status: "suspended" }, created_at: at(-10) },
      ...Object.values(events)
        .filter((event) => event.spec.status === "published")
        .map((event) => ({ user_id: admin.id, action: "update" as const, table_name: "events", record_id: event.id, old_data: { status: "pending_review" }, new_data: { status: "published" } })),
      { user_id: admin.id, action: "update", table_name: "users", record_id: inactive.id, old_data: { is_active: true }, new_data: { is_active: false } },
      { user_id: admin.id, action: "create", table_name: "notifications", new_data: { broadcast: "buyer", title: "Promo UKK2026" } },
    ],
  });
  await prisma.activity_logs.createMany({
    data: [
      { user_id: gateCrew.id, activity: "login" },
      { user_id: arunikaCrew.id, activity: "login" },
    ],
  });

  const totals = await Promise.all([prisma.events.count(), prisma.ticket_types.count(), prisma.orders.count(), prisma.tickets.count()]);
  console.info(`Events: ${totals[0]}, ticket types: ${totals[1]}, orders: ${totals[2]}, e-tickets: ${totals[3]}, foto di Cloudinary: ${hosted.size}/${Object.keys(PHOTOS).length}`);
}

main()
  .then(() => console.info(`Seed selesai. Semua akun memakai password "${PASSWORD}".`))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
