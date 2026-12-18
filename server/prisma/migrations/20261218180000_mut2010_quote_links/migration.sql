-- MUT-2010 (epic MUT-2005, ADR-655): a quote's public link and its acceptance. Additive: two tables, their indexes and
-- foreign keys to the profile. The quote is a retained legal record without foreign keys (MUT-644), so quoteId is a
-- plain id. At most one live link per quote, enforced by a partial unique index (Prisma can't declare it).
--
-- To revert, ship a new migration: DROP TABLE "quote_acceptances"; DROP TABLE "quote_links";

-- CreateTable
CREATE TABLE "quote_links" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "tokenDigest" VARCHAR(64) NOT NULL,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "lastOpenedAt" TIMESTAMP(3),

    CONSTRAINT "quote_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_acceptances" (
    "quoteId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL,
    "acceptedOn" VARCHAR(10) NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "uaFamily" VARCHAR(32),
    "linkId" UUID,
    "recordedByUserId" UUID,

    CONSTRAINT "quote_acceptances_pkey" PRIMARY KEY ("quoteId")
);

-- CreateIndex
CREATE UNIQUE INDEX "quote_links_tokenDigest_key" ON "quote_links"("tokenDigest");

-- CreateIndex
CREATE INDEX "quote_links_organizationId_quoteId_idx" ON "quote_links"("organizationId", "quoteId");

-- One live link per quote.
CREATE UNIQUE INDEX "quote_links_one_live_key" ON "quote_links"("quoteId") WHERE "revokedAt" IS NULL;

-- CreateIndex
CREATE INDEX "quote_acceptances_organizationId_idx" ON "quote_acceptances"("organizationId");

-- AddForeignKey
ALTER TABLE "quote_links" ADD CONSTRAINT "quote_links_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_acceptances" ADD CONSTRAINT "quote_acceptances_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
