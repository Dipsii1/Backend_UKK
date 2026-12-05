-- AlterTable
ALTER TABLE "vouchers" ADD COLUMN "ticket_type_id" BIGINT;

-- CreateIndex
CREATE INDEX "vouchers_ticket_type_id_idx" ON "vouchers"("ticket_type_id");

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_ticket_type_id_fkey" FOREIGN KEY ("ticket_type_id") REFERENCES "ticket_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
