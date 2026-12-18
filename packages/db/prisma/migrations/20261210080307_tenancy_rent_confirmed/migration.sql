-- AlterTable
ALTER TABLE "Tenancy" ADD COLUMN     "rentConfirmedAt" TIMESTAMP(3);

-- Backfill (TEN-22): a tenancy that already has a rent charge has a confirmed basis, so existing
-- statements keep their figures. Tenancies with no charge stay null = "not confirmed".
UPDATE "Tenancy" SET "rentConfirmedAt" = CURRENT_TIMESTAMP
WHERE "id" IN (SELECT DISTINCT "tenancyId" FROM "RentCharge");
