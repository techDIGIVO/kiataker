-- PRD v2.02: a property is added as an address (its Property File) and units are added when a
-- tenancy is recorded; each acceptance carries its Acceptance Record; an existing tenancy's rent
-- for the current period stays unconfirmed until the landlord answers (TEN-22).
ALTER TABLE "TermsAcceptance" ADD COLUMN "record" JSONB;
ALTER TABLE "Property" ADD COLUMN "details" JSONB;
ALTER TABLE "Building" ADD COLUMN "basis" TEXT,
  ADD COLUMN "authorityEvidence" JSONB,
  ADD COLUMN "lga" TEXT,
  ADD COLUMN "lcda" TEXT,
  ADD COLUMN "details" JSONB,
  ADD COLUMN "structures" JSONB,
  ADD COLUMN "termsAcceptanceId" TEXT;
ALTER TABLE "Tenancy" ADD COLUMN "rentPosition" TEXT;
