-- MUT-2452 (epic MUT-2445, ADR-750): what a sole trader takes from their business, one row read by the business and by the person's You.
-- Additive: one new empty table; the older revision never reads it. No backfill.
-- Rollback: DROP TABLE "own_withdrawals";

CREATE TABLE "own_withdrawals" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    -- A plain id: when the person's account goes, the business keeps the row and forgets who.
    "personUserId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "occurredOn" VARCHAR(10) NOT NULL,
    "note" VARCHAR(500),
    "noteFrom" VARCHAR(8),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "own_withdrawals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "own_withdrawals_amount_check" CHECK ("amountMinor" > 0),
    CONSTRAINT "own_withdrawals_note_check" CHECK (("note" IS NULL) = ("noteFrom" IS NULL) AND ("noteFrom" IS NULL OR "noteFrom" IN ('BUSINESS', 'YOU')))
);

CREATE INDEX "own_withdrawals_organizationId_occurredOn_idx" ON "own_withdrawals"("organizationId", "occurredOn" DESC);
CREATE INDEX "own_withdrawals_personUserId_occurredOn_idx" ON "own_withdrawals"("personUserId", "occurredOn" DESC);

ALTER TABLE "own_withdrawals" ADD CONSTRAINT "own_withdrawals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
