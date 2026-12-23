-- MUT-1283 (epic MUT-1277, ADR-564 d9): books opened on an existing profile. Additive.
-- The first day the books cover; earlier records are inside the opening entry. Null: opened with no history.
ALTER TABLE "gl_books" ADD COLUMN "openingDate" VARCHAR(10);

-- What each record from before that day added to the opening entry.
CREATE TABLE "gl_opening_records" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "sourceType" VARCHAR(32) NOT NULL,
    "sourceId" UUID NOT NULL,
    "entryDate" VARCHAR(10) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "sourceVersion" INTEGER,
    "documentRef" UUID,
    "lines" JSONB NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "gl_opening_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "gl_opening_records_organizationId_sourceType_sourceId_key" ON "gl_opening_records"("organizationId", "sourceType", "sourceId");

ALTER TABLE "gl_opening_records" ADD CONSTRAINT "gl_opening_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A reversal of one record's share of the opening entry names no entry of its own.
ALTER TABLE "gl_entries" DROP CONSTRAINT "gl_entries_reversal_names_its_entry";
ALTER TABLE "gl_entries" ADD CONSTRAINT "gl_entries_only_a_reversal_names_an_entry" CHECK ("reversalOfId" IS NULL OR "kind" = 'REVERSAL');
