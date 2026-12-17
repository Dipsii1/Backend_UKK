# syntax=docker/dockerfile:1

############################## Build ##############################
FROM node:22-alpine AS build
WORKDIR /app

# prisma.config.ts membaca DATABASE_URL saat `prisma generate`.
# Generate tidak membuka koneksi database, jadi nilai dummy cukup untuk tahap build.
ENV DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ukk_build"

COPY package.json package-lock.json ./
# Lewati lifecycle script (postinstall `prisma generate` dijalankan manual setelah source tersalin).
RUN npm ci --ignore-scripts

COPY prisma ./prisma
COPY prisma.config.ts tsconfig.json ./
COPY src ./src

# `npm run build` = prisma generate (client ke src/generated/prisma) + tsc (ke dist/)
RUN npm run build

# Prisma Client digenerate ke src/generated/prisma, tetapi runtime dijalankan dari dist/
# (import relatif ../generated/prisma/client.js), jadi client ikut disalin ke dist/generated.
RUN mkdir -p dist/generated && cp -R src/generated/prisma dist/generated/

############################## Runtime ##############################
FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production

# prisma.config.ts & schema dibutuhkan saat install (postinstall `prisma generate`)
# dan saat `prisma migrate deploy` di awal container.
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma

# Jalankan lifecycle script agar engine Prisma dan bcrypt terpasang saat build (sebagai root).
# DATABASE_URL dummy hanya untuk `prisma generate`; tidak disimpan sebagai ENV image.
RUN DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ukk" npm ci --omit=dev \
  && npm cache clean --force \
  # client hasil generate postinstall tidak dipakai; runtime memakai salinan di dist/
  && rm -rf src

COPY --from=build /app/dist ./dist

RUN addgroup -S app && adduser -S app -G app
USER app

EXPOSE 5000

# /api/v1/health mengecek koneksi database, jadi healthcheck gagal bila DB tidak terjangkau.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Terapkan migration yang belum jalan (idempoten), lalu start server.
# `exec` agar node menjadi PID 1 sehingga menerima sinyal stop dari Docker.
CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/index.js"]
