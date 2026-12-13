-- AlterTable
ALTER TABLE "payments" DROP COLUMN "redirect_url",
DROP COLUMN "snap_token",
ADD COLUMN     "deeplink_url" TEXT,
ADD COLUMN     "qr_url" TEXT,
ADD COLUMN     "va_number" TEXT;
