-- The overdue rent decision can wait: Give more time (7 days), a notice in progress, or a payment
-- the landlord reported that our team checks (KO-TN-23).
ALTER TABLE "RentCharge" ADD COLUMN "waitUntil" TIMESTAMP(3), ADD COLUMN "waitReason" TEXT;
