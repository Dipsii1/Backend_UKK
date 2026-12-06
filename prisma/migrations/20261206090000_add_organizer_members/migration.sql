-- CreateEnum
CREATE TYPE "OrganizerMemberRole" AS ENUM ('admin', 'editor', 'viewer');

-- CreateTable
CREATE TABLE "organizer_members" (
    "id" BIGSERIAL NOT NULL,
    "organizer_id" BIGINT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "role" "OrganizerMemberRole" NOT NULL DEFAULT 'viewer',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "organizer_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizer_members_user_id_key" ON "organizer_members"("user_id");

-- CreateIndex
CREATE INDEX "organizer_members_organizer_id_idx" ON "organizer_members"("organizer_id");

-- AddForeignKey
ALTER TABLE "organizer_members" ADD CONSTRAINT "organizer_members_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "organizers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizer_members" ADD CONSTRAINT "organizer_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
