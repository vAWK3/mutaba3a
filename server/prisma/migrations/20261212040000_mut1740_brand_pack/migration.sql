-- MUT-1740 (epic MUT-713, ADR-513 d5): Malafat's brand pack for a firm it syncs, as MTB3A keeps it. Additive: two new
-- tables, nothing existing changes. Purged with the profile (prisma-purge-tables.ts).
CREATE TABLE "issuer_brand_packs" (
    "organizationId" UUID NOT NULL,
    "version" TIMESTAMP(3) NOT NULL,
    "firmName" VARCHAR(200) NOT NULL,
    "address" VARCHAR(300),
    "phone" VARCHAR(40),
    "email" VARCHAR(254),
    "website" VARCHAR(200),
    "footerNote" VARCHAR(300),
    "footerTooLong" BOOLEAN NOT NULL DEFAULT false,
    "documentStyle" VARCHAR(32),
    "signatoryName" VARCHAR(120),
    "links" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "issuer_brand_packs_pkey" PRIMARY KEY ("organizationId")
);

CREATE TABLE "issuer_brand_locales" (
    "organizationId" UUID NOT NULL,
    "locale" VARCHAR(2) NOT NULL,
    "firmName" VARCHAR(200),
    "address" VARCHAR(300),
    CONSTRAINT "issuer_brand_locales_pkey" PRIMARY KEY ("organizationId", "locale")
);
