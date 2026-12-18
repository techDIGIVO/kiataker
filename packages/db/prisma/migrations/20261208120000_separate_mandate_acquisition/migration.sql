-- Service Mandates are separate from the platform Terms and only exist once a landlord accepts one.
ALTER TABLE "Mandate" ADD COLUMN "service" TEXT;
ALTER TABLE "Mandate" ADD COLUMN "scope" JSONB;
ALTER TABLE "Mandate" ADD COLUMN "acceptanceId" TEXT;

-- Mandates created automatically with a Property File were never accepted by the landlord:
-- they stay on record but no longer count as active.
UPDATE "Mandate" SET "status" = 'PENDING_ACCEPTANCE' WHERE "service" IS NULL AND "status" = 'ACTIVE';

-- Field acquisition links, tagged by LG or LCDA.
CREATE TABLE "AcquisitionLink" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "lga" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "place" TEXT,
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcquisitionLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AcquisitionLink_code_key" ON "AcquisitionLink"("code");
