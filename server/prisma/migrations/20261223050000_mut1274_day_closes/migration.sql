-- MUT-1274: the day close (Z). Additive: two new tables. A close is kept with the issued documents and never changed.
CREATE TABLE "issued_day_closes" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "number" INTEGER NOT NULL,
  "businessDate" VARCHAR(10) NOT NULL,
  "closedAt" TIMESTAMP(3) NOT NULL,
  "closedByUserId" UUID NOT NULL,
  "closedByDeviceId" UUID,
  "ranges" JSONB NOT NULL,
  "totals" JSONB NOT NULL,
  "cashCurrency" VARCHAR(3) NOT NULL,
  "openingFloatMinor" BIGINT,
  "countedCashMinor" BIGINT,
  "expectedCashMinor" BIGINT NOT NULL,
  "requestKey" TEXT NOT NULL,
  CONSTRAINT "issued_day_closes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "issued_day_closes_organizationId_number_key" ON "issued_day_closes"("organizationId", "number");
CREATE UNIQUE INDEX "issued_day_closes_organizationId_businessDate_key" ON "issued_day_closes"("organizationId", "businessDate");
CREATE UNIQUE INDEX "issued_day_closes_organizationId_requestKey_key" ON "issued_day_closes"("organizationId", "requestKey");

CREATE TABLE "issued_day_close_counters" (
  "organizationId" UUID NOT NULL,
  "next" INTEGER NOT NULL,
  CONSTRAINT "issued_day_close_counters_pkey" PRIMARY KEY ("organizationId")
);

CREATE TRIGGER "issued_day_closes_immutable" BEFORE UPDATE OR DELETE ON "issued_day_closes" FOR EACH ROW EXECUTE FUNCTION "issuing_refuse_change"();
CREATE TRIGGER "issued_day_closes_no_truncate" BEFORE TRUNCATE ON "issued_day_closes" FOR EACH STATEMENT EXECUTE FUNCTION "issuing_refuse_change"();
