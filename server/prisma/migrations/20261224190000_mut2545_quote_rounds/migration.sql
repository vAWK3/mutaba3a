-- MUT-2545 (epic MUT-2445, ADR-764): a quote's rounds, what the customer asked to change, and quotes not sent yet.
-- Additive: three nullable columns on issued_documents (no row is changed: null is round 1), two tables, their indexes and
-- foreign keys to the profile. A quote is a retained legal record without foreign keys (MUT-644), so quote ids are plain.
-- The partial unique index lets a quote be replaced once (Prisma can't declare it).
--
-- To revert, ship a new migration: DROP TABLE "quote_drafts"; DROP TABLE "quote_change_requests"; and drop the three
-- columns with their constraint and indexes.

-- AlterTable
ALTER TABLE "issued_documents" ADD COLUMN "quoteReplacesId" UUID,
ADD COLUMN "quoteRootId" UUID,
ADD COLUMN "quoteRound" INTEGER;

-- A round names the quote before it, the first of its chain and its place (2, 3, …): all three, on a quote only.
ALTER TABLE "issued_documents" ADD CONSTRAINT "issued_documents_quote_round" CHECK (
    ("quoteReplacesId" IS NULL AND "quoteRootId" IS NULL AND "quoteRound" IS NULL)
    OR ("docType" = 'QUOTE' AND "quoteReplacesId" IS NOT NULL AND "quoteRootId" IS NOT NULL AND "quoteRound" IS NOT NULL AND "quoteRound" >= 2 AND "quoteReplacesId" <> "id")
);

-- CreateTable
CREATE TABLE "quote_change_requests" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "linkId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_drafts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID,
    "replacesQuoteId" UUID,
    "currency" VARCHAR(3) NOT NULL,
    "title" VARCHAR(500) NOT NULL,
    "grossMinor" BIGINT,
    "validUntil" VARCHAR(10),
    "body" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_drafts_pkey" PRIMARY KEY ("id")
);

-- One round after another: a quote is replaced at most once.
CREATE UNIQUE INDEX "issued_documents_quoteReplacesId_key" ON "issued_documents"("quoteReplacesId") WHERE "quoteReplacesId" IS NOT NULL;

-- CreateIndex
CREATE INDEX "issued_documents_quoteRootId_idx" ON "issued_documents"("quoteRootId");

-- CreateIndex
CREATE INDEX "quote_change_requests_organizationId_quoteId_idx" ON "quote_change_requests"("organizationId", "quoteId");

-- CreateIndex
CREATE INDEX "quote_drafts_organizationId_updatedAt_idx" ON "quote_drafts"("organizationId", "updatedAt");

-- AddForeignKey
ALTER TABLE "quote_change_requests" ADD CONSTRAINT "quote_change_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_drafts" ADD CONSTRAINT "quote_drafts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
