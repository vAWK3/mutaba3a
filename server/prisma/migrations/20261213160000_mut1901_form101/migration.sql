-- MUT-1901 (epic MUT-1884, story MUT-1887): electronic Form 101 (the Tax Authority's 2026 rules, ref 2026-000058).
-- Additive: four new tables (versions, children, attachments, the employee's invitations), their indexes, CHECKs, and a
-- trigger that keeps a locked version's data. Nothing existing changes; old code ignores them.
-- Rollback: DROP TABLE "form101_attachments", "form101_children", "form101_invitations", "form101_versions";
--           DROP FUNCTION "form101_versions_locked_guard"();

-- CreateTable
CREATE TABLE "form101_versions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "taxYear" INTEGER NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "supersedesId" UUID,
    "status" VARCHAR(16) NOT NULL,
    "rulesVersion" VARCHAR(20) NOT NULL,
    "data" JSONB NOT NULL,
    "carriedParts" TEXT[],
    "confirmedParts" TEXT[],
    "declarationText" TEXT,
    "declarationLocale" VARCHAR(5),
    "declarationHash" VARCHAR(64),
    "employeeConfirmedAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "employeePdfAttachmentId" UUID,
    "toSignPdfAttachmentId" UUID,
    "acceptedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "rejectedReason" VARCHAR(500),
    "reviewedByUserId" UUID,
    "signedPdfAttachmentId" UUID,
    "signedAt" TIMESTAMP(3),
    "signatureMethod" VARCHAR(8),
    "signatureValidationAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form101_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form101_children" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "sealed" TEXT NOT NULL,
    "inCustody" BOOLEAN,
    "childAllowance" BOOLEAN,

    CONSTRAINT "form101_children_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form101_attachments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "row" INTEGER,
    "attachmentId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form101_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form101_invitations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "taxYear" INTEGER NOT NULL,
    "tokenDigest" VARCHAR(64) NOT NULL,
    "contactKind" VARCHAR(8) NOT NULL,
    "contactSealed" TEXT NOT NULL,
    "locale" VARCHAR(5) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "passcodeHash" TEXT,
    "passcodeSetAt" TIMESTAMP(3),
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "codeDigest" VARCHAR(64),
    "codeExpiresAt" TIMESTAMP(3),
    "codeAttempts" INTEGER NOT NULL DEFAULT 0,
    "lastSignInAt" TIMESTAMP(3),
    "usesCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "form101_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "form101_versions_organizationId_status_idx" ON "form101_versions"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "form101_versions_employeeId_taxYear_versionNo_key" ON "form101_versions"("employeeId", "taxYear", "versionNo");

-- CreateIndex
CREATE UNIQUE INDEX "form101_children_versionId_position_key" ON "form101_children"("versionId", "position");

-- CreateIndex
CREATE INDEX "form101_attachments_versionId_idx" ON "form101_attachments"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "form101_invitations_tokenDigest_key" ON "form101_invitations"("tokenDigest");

-- CreateIndex
CREATE INDEX "form101_invitations_employeeId_taxYear_idx" ON "form101_invitations"("employeeId", "taxYear");

-- CreateIndex
CREATE INDEX "form101_invitations_organizationId_idx" ON "form101_invitations"("organizationId");

-- AddForeignKey
ALTER TABLE "form101_versions" ADD CONSTRAINT "form101_versions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form101_versions" ADD CONSTRAINT "form101_versions_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form101_children" ADD CONSTRAINT "form101_children_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "form101_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form101_attachments" ADD CONSTRAINT "form101_attachments_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "form101_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form101_invitations" ADD CONSTRAINT "form101_invitations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form101_invitations" ADD CONSTRAINT "form101_invitations_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Closed sets (Prisma can't express a CHECK).
ALTER TABLE "form101_versions" ADD CONSTRAINT "form101_versions_status_check" CHECK ("status" IN ('DRAFT', 'EMPLOYEE_SIGNED', 'ACCEPTED', 'REJECTED'));
ALTER TABLE "form101_versions" ADD CONSTRAINT "form101_versions_signature_method_check" CHECK ("signatureMethod" IS NULL OR "signatureMethod" IN ('UPLOAD', 'IN_APP'));
ALTER TABLE "form101_versions" ADD CONSTRAINT "form101_versions_version_no_check" CHECK ("versionNo" >= 1 AND "taxYear" BETWEEN 2000 AND 2100);
ALTER TABLE "form101_versions" ADD CONSTRAINT "form101_versions_parts_check" CHECK ("carriedParts" <@ ARRAY['B', 'C', 'F']::TEXT[] AND "confirmedParts" <@ ARRAY['B', 'C', 'F']::TEXT[]);
ALTER TABLE "form101_invitations" ADD CONSTRAINT "form101_invitations_contact_kind_check" CHECK ("contactKind" IN ('MOBILE', 'EMAIL'));

-- One document per version, kind and row (a row only for per-row kinds).
CREATE UNIQUE INDEX "form101_attachments_version_kind_row_key" ON "form101_attachments"("versionId", "kind", COALESCE("row", -1));

-- One live (not revoked) invitation per employee and tax year; partial, so it lives here only.
CREATE UNIQUE INDEX "form101_invitations_one_live_key" ON "form101_invitations"("employeeId", "taxYear") WHERE "revokedAt" IS NULL;

-- Locked means locked (rules ב.2.ו–י): once a version leaves DRAFT, its data, parts, declaration and identity never
-- change; the review (status, review and signing columns) may still move it on. Deletes (the retention purge) pass.
CREATE FUNCTION "form101_versions_locked_guard"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' AND (
    NEW."data" IS DISTINCT FROM OLD."data"
    OR NEW."carriedParts" IS DISTINCT FROM OLD."carriedParts"
    OR NEW."confirmedParts" IS DISTINCT FROM OLD."confirmedParts"
    OR NEW."declarationText" IS DISTINCT FROM OLD."declarationText"
    OR NEW."declarationHash" IS DISTINCT FROM OLD."declarationHash"
    OR NEW."employeeId" IS DISTINCT FROM OLD."employeeId"
    OR NEW."taxYear" IS DISTINCT FROM OLD."taxYear"
    OR NEW."versionNo" IS DISTINCT FROM OLD."versionNo"
    OR NEW."status" = 'DRAFT'
  ) THEN
    RAISE EXCEPTION 'form 101 version % is locked', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "form101_versions_locked" BEFORE UPDATE ON "form101_versions" FOR EACH ROW EXECUTE FUNCTION "form101_versions_locked_guard"();
