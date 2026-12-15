-- MUT-2028 (epic MUT-2025, ADR-571): an Owed records whether its typed amount included VAT or VAT came on top, so the
-- document issued from it follows. Additive: one nullable column, no default (every existing row reads null: no VAT
-- choice was made); the older revision never reads it. Renumber at merge if another migration took the
-- timestamp (MUT-1647 has 20261214200000, MUT-1975 follows it).
-- Also the profile's default (Before VAT = false). Rollback: ALTER TABLE "receivables" DROP COLUMN "pricesIncludeVat"; ALTER TABLE "organizations" DROP COLUMN "owedPricesIncludeVat";

ALTER TABLE "receivables" ADD COLUMN "pricesIncludeVat" BOOLEAN;
ALTER TABLE "organizations" ADD COLUMN "owedPricesIncludeVat" BOOLEAN NOT NULL DEFAULT false;
