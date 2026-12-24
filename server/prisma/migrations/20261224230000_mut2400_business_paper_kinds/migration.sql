-- MUT-2400 (epic MUT-1840, ADR-766): the custom document types a profile uses. Additive: one table, its index and its key
-- to the profile. business_papers is unchanged: a custom paper's kind is `custom_…` in the same text column.
--
-- To revert, ship a new migration: DROP TABLE "business_paper_kinds";

-- CreateTable
CREATE TABLE "business_paper_kinds" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "askingOrganizationId" UUID NOT NULL,
    "libraryTypeId" VARCHAR(200) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_paper_kinds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "business_paper_kinds_organizationId_kind_key" ON "business_paper_kinds"("organizationId", "kind");

-- AddForeignKey
ALTER TABLE "business_paper_kinds" ADD CONSTRAINT "business_paper_kinds_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
