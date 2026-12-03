-- MUT-1065 (epic MUT-579): the partner terms' status (DRAFT until the operator makes the version FINAL), append-only. Additive: one new table. Old code ignores it.
-- Rollback: DROP TABLE "partner_terms_status_changes";

-- CreateTable
CREATE TABLE "partner_terms_status_changes" (
    "id" UUID NOT NULL,
    "termsVersion" VARCHAR(10) NOT NULL,
    "state" VARCHAR(8) NOT NULL,
    "textSha256" JSONB NOT NULL,
    "createdBy" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_terms_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partner_terms_status_changes_termsVersion_createdAt_idx" ON "partner_terms_status_changes"("termsVersion", "createdAt");
