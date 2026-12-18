-- MUT-2009 (epic MUT-2005): imports of customers and suppliers from a CSV or Excel file. Additive: one table.
CREATE TABLE "contact_imports" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "createdByUserId" UUID,
    "kind" VARCHAR(10) NOT NULL,
    "format" VARCHAR(4) NOT NULL,
    "storageKey" TEXT,
    "sizeBytes" INTEGER NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'UPLOADED',
    "mapping" JSONB,
    "result" JSONB,
    "committedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contact_imports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "contact_imports_kind" CHECK ("kind" IN ('CUSTOMERS', 'SUPPLIERS')),
    CONSTRAINT "contact_imports_format" CHECK ("format" IN ('CSV', 'XLSX')),
    CONSTRAINT "contact_imports_status" CHECK ("status" IN ('UPLOADED', 'PREVIEWED', 'COMMITTING', 'COMMITTED'))
);

CREATE INDEX "contact_imports_expiresAt_idx" ON "contact_imports"("expiresAt");
CREATE INDEX "contact_imports_organizationId_createdAt_idx" ON "contact_imports"("organizationId", "createdAt");

ALTER TABLE "contact_imports" ADD CONSTRAINT "contact_imports_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contact_imports" ADD CONSTRAINT "contact_imports_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
