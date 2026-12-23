-- MUT-1285 (epic MUT-1277, ADR-564 d10): the closed years of a profile's books. A row is a closed year; reopening deletes it. Additive.
CREATE TABLE "gl_fiscal_years" (
    "organizationId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL,
    "closingEntryId" UUID,

    CONSTRAINT "gl_fiscal_years_pkey" PRIMARY KEY ("organizationId","year")
);

ALTER TABLE "gl_fiscal_years" ADD CONSTRAINT "gl_fiscal_years_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
