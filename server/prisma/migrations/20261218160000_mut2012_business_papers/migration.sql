-- MUT-2012 (epic MUT-2005, ADR-656): standard business papers and their share links. Additive: one attachment kind, two
-- tables, their indexes and keys to the profile. One current paper per kind, enforced by a partial unique index.
--
-- To revert, ship a new migration: DROP TABLE "business_paper_links"; DROP TABLE "business_papers"; (an enum value stays).

-- AlterEnum
ALTER TYPE "AttachmentKind" ADD VALUE 'BUSINESS_PAPER';

-- CreateTable
CREATE TABLE "business_papers" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "attachmentId" UUID NOT NULL,
    "issuedOn" VARCHAR(10),
    "expiresOn" VARCHAR(10),
    "replacedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "reminderThreshold" INTEGER,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_papers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_paper_links" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "paperId" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "tokenDigest" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "lastOpenedAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_paper_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_papers_organizationId_kind_idx" ON "business_papers"("organizationId", "kind");

-- CreateIndex
CREATE INDEX "business_papers_expiresOn_idx" ON "business_papers"("expiresOn");

-- One current paper per kind.
CREATE UNIQUE INDEX "business_papers_one_current_key" ON "business_papers"("organizationId", "kind") WHERE "replacedAt" IS NULL AND "deletedAt" IS NULL;

-- A file is one paper's.
CREATE UNIQUE INDEX "business_papers_attachmentId_key" ON "business_papers"("attachmentId");

-- CreateIndex
CREATE UNIQUE INDEX "business_paper_links_tokenDigest_key" ON "business_paper_links"("tokenDigest");

-- CreateIndex
CREATE INDEX "business_paper_links_organizationId_createdAt_idx" ON "business_paper_links"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "business_paper_links_paperId_idx" ON "business_paper_links"("paperId");

-- AddForeignKey
ALTER TABLE "business_papers" ADD CONSTRAINT "business_papers_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_paper_links" ADD CONSTRAINT "business_paper_links_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
