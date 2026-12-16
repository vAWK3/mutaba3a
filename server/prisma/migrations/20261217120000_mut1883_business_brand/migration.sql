-- MUT-1883 (epic MUT-1747, ADR-542): one comprehensive business profile, edited in MTB3A only.
-- 1. Additive: two new tables (the brand beyond the issuer details, and its per-language name, address and tagline),
--    empty, no backfill; the older revision never reads them. Purged with the profile (prisma-purge-tables.ts).
-- 2. Malafat's brand-pack push is retired (PUT /v1/integration/brand-pack answers 410), so its key scope `firm:write`
--    leaves the vocabulary: keys that hold it lose it. The older revision still lists the scope as optional, so a key
--    without it keeps working there (it only reports the scope missing).
-- Rollback: DROP TABLE "business_brand_locales"; DROP TABLE "business_brand"; (the scope is not given back: re-issue the key).

CREATE TABLE "business_brand" (
    "organizationId" UUID NOT NULL,
    "brandColor" VARCHAR(7),
    "documentLanguages" TEXT[],
    "socialLinks" JSONB NOT NULL,
    "replyToEmail" VARCHAR(254),
    "disclaimer" VARCHAR(5000),
    "pageLayout" JSONB NOT NULL,
    "version" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_brand_pkey" PRIMARY KEY ("organizationId")
);

CREATE TABLE "business_brand_locales" (
    "organizationId" UUID NOT NULL,
    "locale" VARCHAR(2) NOT NULL,
    "firmName" VARCHAR(200),
    "address" VARCHAR(300),
    "tagline" VARCHAR(200),

    CONSTRAINT "business_brand_locales_pkey" PRIMARY KEY ("organizationId", "locale")
);

UPDATE "api_keys" SET "scopes" = array_remove("scopes", 'firm:write') WHERE 'firm:write' = ANY("scopes");
