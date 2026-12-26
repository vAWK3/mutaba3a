-- MUT-2622 (ADR-795): personal money in. Additive only: no row and no amount is changed. Safe to run twice.
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "moneyKind" VARCHAR(16);
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "payer" VARCHAR(80);
ALTER TABLE "regular_items" ADD COLUMN IF NOT EXISTS "moneyKind" VARCHAR(16);
ALTER TABLE "regular_items" ADD COLUMN IF NOT EXISTS "payDay" SMALLINT;
ALTER TABLE "regular_items" ADD COLUMN IF NOT EXISTS "businessId" UUID;

CREATE TABLE IF NOT EXISTS "regular_months" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "itemId" UUID NOT NULL,
  "month" VARCHAR(7) NOT NULL,
  "state" VARCHAR(12) NOT NULL,
  "paymentId" UUID,
  "withdrawalId" UUID,
  "madeMoney" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "regular_months_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "regular_months_state" CHECK ("state" IN ('RECEIVED', 'NOT_RECEIVED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "regular_months_itemId_month_key" ON "regular_months" ("itemId", "month");
CREATE INDEX IF NOT EXISTS "regular_months_organizationId_month_idx" ON "regular_months" ("organizationId", "month");

DO $$ BEGIN
  ALTER TABLE "regular_months" ADD CONSTRAINT "regular_months_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "regular_months" ADD CONSTRAINT "regular_months_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "regular_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
