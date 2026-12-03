-- MUT-993 (epic MUT-989, ADR-396): upload links an employee uses to send their own documents, with no account. Additive:
-- one new table. Only the token's digest is stored. One live link per employee: a partial unique index on the rows not
-- revoked (creating a link revokes the others in the same transaction). Old code ignores it.
-- Rollback: DROP TABLE "employee_upload_links";

-- CreateTable
CREATE TABLE "employee_upload_links" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "tokenDigest" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "uploadsCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "employee_upload_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employee_upload_links_tokenDigest_key" ON "employee_upload_links"("tokenDigest");

-- CreateIndex
CREATE INDEX "employee_upload_links_employeeId_idx" ON "employee_upload_links"("employeeId");

-- CreateIndex
CREATE INDEX "employee_upload_links_organizationId_idx" ON "employee_upload_links"("organizationId");

-- AddForeignKey
ALTER TABLE "employee_upload_links" ADD CONSTRAINT "employee_upload_links_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_upload_links" ADD CONSTRAINT "employee_upload_links_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One live (not revoked) link per employee; Prisma's schema can't express a partial index, so it lives here only.
CREATE UNIQUE INDEX "employee_upload_links_one_live_key" ON "employee_upload_links"("employeeId") WHERE "revokedAt" IS NULL;
