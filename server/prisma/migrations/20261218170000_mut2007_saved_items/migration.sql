-- MUT-2007 (epic MUT-2005): a profile's saved items for document lines. Additive: a new table, empty, no backfill; the older
-- revision never reads it. A copy, never a reference (issued lines keep their own text and prices); archived, never deleted.
-- Rollback: DROP TABLE "saved_items";

CREATE TABLE "saved_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "names" JSONB NOT NULL,
    "nameKeys" TEXT[],
    "searchText" TEXT NOT NULL,
    "kind" VARCHAR(7) NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "pricesIncludeVat" BOOLEAN NOT NULL,
    "vatExempt" BOOLEAN NOT NULL,
    "unit" VARCHAR(20),
    "archivedAt" TIMESTAMP(3),
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "saved_items_kind_check" CHECK ("kind" IN ('GOODS', 'SERVICE')),
    CONSTRAINT "saved_items_price_check" CHECK ("unitPriceMinor" >= 0)
);

CREATE INDEX "saved_items_organizationId_archivedAt_lastUsedAt_idx" ON "saved_items"("organizationId", "archivedAt", "lastUsedAt" DESC);

ALTER TABLE "saved_items" ADD CONSTRAINT "saved_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
