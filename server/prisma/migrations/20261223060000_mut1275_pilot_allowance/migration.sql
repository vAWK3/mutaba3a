-- MUT-1275: a pilot grant may carry a higher monthly document cap. Only a pilot (a cohort) can, and it ends with the grant.
ALTER TABLE "entitlement_grants" ADD COLUMN "documentsPerMonth" INTEGER;
ALTER TABLE "entitlement_grants" ADD CONSTRAINT "entitlement_grants_allowance_check"
  CHECK ("documentsPerMonth" IS NULL OR ("cohort" IS NOT NULL AND "documentsPerMonth" BETWEEN 1 AND 1000000));
