-- AlterTable
ALTER TABLE "vouchers" ADD COLUMN "event_id" BIGINT;

-- CreateIndex
CREATE INDEX "vouchers_event_id_idx" ON "vouchers"("event_id");

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
