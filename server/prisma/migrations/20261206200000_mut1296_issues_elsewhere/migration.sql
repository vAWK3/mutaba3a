-- MUT-1296 (ADR-457): "We issue invoices in another system", a per-profile switch. Additive: a constant default is
-- metadata-only in Postgres 11+ (no table rewrite, no backfill). Only ever true on a BUSINESS profile.
ALTER TABLE "organizations" ADD COLUMN "issuesInvoicesElsewhere" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_issues_elsewhere_business_check"
  CHECK (NOT "issuesInvoicesElsewhere" OR "profileType" = 'BUSINESS');
