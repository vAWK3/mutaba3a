-- MUT-2462 (epic MUT-2447, ADR-777): what comes in and goes out regularly on a person's You, and the suggestions put away.
-- Additive: two new empty tables; the older revision never reads them. No backfill.
-- Rollback: DROP TABLE "regular_dismissals", "regular_items";

CREATE TABLE "regular_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "name" VARCHAR(80),
    "currency" VARCHAR(3) NOT NULL,
    "amountMinor" BIGINT,
    "upToMinor" BIGINT,
    "intervalMonths" SMALLINT NOT NULL,
    "startMonth" VARCHAR(7) NOT NULL,
    "endMonth" VARCHAR(7),
    "categoryId" UUID,
    "vendorId" UUID,
    "customerId" UUID,
    "suggestionKey" VARCHAR(120),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "regular_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "regular_items_kind_check" CHECK ("kind" IN ('COST', 'INCOME', 'PAY_YOURSELF')),
    CONSTRAINT "regular_items_interval_check" CHECK ("intervalMonths" IN (1, 2, 3, 4, 6, 12)),
    CONSTRAINT "regular_items_months_check" CHECK ("endMonth" IS NULL OR "endMonth" >= "startMonth"),
    CONSTRAINT "regular_items_amount_check" CHECK (
        ("upToMinor" IS NULL AND ("amountMinor" IS NULL OR "amountMinor" > 0))
        OR ("upToMinor" IS NOT NULL AND "amountMinor" IS NOT NULL AND "amountMinor" >= 0 AND "upToMinor" > "amountMinor")
    )
);

CREATE UNIQUE INDEX "regular_items_organizationId_suggestionKey_key" ON "regular_items"("organizationId", "suggestionKey");
ALTER TABLE "regular_items" ADD CONSTRAINT "regular_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "regular_dismissals" (
    "organizationId" UUID NOT NULL,
    "key" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "regular_dismissals_pkey" PRIMARY KEY ("organizationId", "key")
);

ALTER TABLE "regular_dismissals" ADD CONSTRAINT "regular_dismissals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
