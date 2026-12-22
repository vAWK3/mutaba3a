-- MUT-2322 (epic MUT-2321): collection sequences. Additive: two new empty tables and three nullable columns on
-- customer_reminder_log, the channel CHECK widened with the contacts a person logs by hand; no backfill. The older
-- revision never reads them, and every row it writes stays valid.
-- Rollback: DROP TABLE "collection_sequences"; DROP TABLE "collection_policies";
--           ALTER TABLE "customer_reminder_log" DROP COLUMN "sequenceId", DROP COLUMN "stage", DROP COLUMN "registered";
--           (then the old channel CHECK, once no PHONE_CALL, IN_PERSON or LETTER row is left).

ALTER TABLE "customer_reminder_log" ADD COLUMN "sequenceId" UUID,
ADD COLUMN "stage" VARCHAR(16),
ADD COLUMN "registered" BOOLEAN;

ALTER TABLE "customer_reminder_log" DROP CONSTRAINT "customer_reminder_log_channel_check";
ALTER TABLE "customer_reminder_log" ADD CONSTRAINT "customer_reminder_log_channel_check" CHECK ("channel" IN ('WHATSAPP', 'EMAIL', 'COPY', 'DOCUMENT_EMAIL', 'PHONE_CALL', 'IN_PERSON', 'LETTER'));
ALTER TABLE "customer_reminder_log" ADD CONSTRAINT "customer_reminder_log_stage_check" CHECK ("stage" IS NULL OR ("stage" IN ('friendly', 'firm', 'final', 'prelegal') AND "sequenceId" IS NOT NULL));
ALTER TABLE "customer_reminder_log" ADD CONSTRAINT "customer_reminder_log_registered_check" CHECK ("registered" IS NULL OR "channel" = 'LETTER');

CREATE INDEX "customer_reminder_log_sequenceId_idx" ON "customer_reminder_log"("sequenceId");

CREATE TABLE "collection_policies" (
    "organizationId" UUID NOT NULL,
    "stages" JSONB,
    "autoStart" BOOLEAN NOT NULL DEFAULT false,
    "minDaysBetweenSteps" INTEGER,
    "caseMinDaysOverdue" INTEGER,
    "caseMinAmount" JSONB,
    "caseMinAttempts" INTEGER,
    "version" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByUserId" UUID,

    CONSTRAINT "collection_policies_pkey" PRIMARY KEY ("organizationId")
);

ALTER TABLE "collection_policies" ADD CONSTRAINT "collection_policies_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "collection_sequences" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "state" VARCHAR(8) NOT NULL,
    "anchorOn" VARCHAR(10) NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "startedByUserId" UUID,
    "pausedAt" TIMESTAMP(3),
    "pauseReason" VARCHAR(16),
    "promisedOn" VARCHAR(10),
    "endedAt" TIMESTAMP(3),
    "endReason" VARCHAR(20),
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_sequences_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "collection_sequences_state_check" CHECK ("state" IN ('ACTIVE', 'PAUSED', 'ENDED')),
    CONSTRAINT "collection_sequences_pause_reason_check" CHECK ("pauseReason" IS NULL OR "pauseReason" IN ('DISPUTED', 'PROMISED', 'PAYMENT_PLAN', 'OTHER')),
    CONSTRAINT "collection_sequences_end_reason_check" CHECK ("endReason" IS NULL OR "endReason" IN ('PAID', 'STOPPED', 'CASE', 'CUSTOMER_ARCHIVED')),
    CONSTRAINT "collection_sequences_ended_check" CHECK (("state" = 'ENDED') = ("endReason" IS NOT NULL AND "endedAt" IS NOT NULL)),
    CONSTRAINT "collection_sequences_paused_check" CHECK (("state" = 'PAUSED') = ("pauseReason" IS NOT NULL)),
    CONSTRAINT "collection_sequences_promise_check" CHECK ("promisedOn" IS NULL OR "pauseReason" = 'PROMISED')
);

CREATE INDEX "collection_sequences_organizationId_state_createdAt_id_idx" ON "collection_sequences"("organizationId", "state", "createdAt", "id");
CREATE INDEX "collection_sequences_org_customer_currency_at_idx" ON "collection_sequences"("organizationId", "customerId", "currency", "createdAt");
CREATE INDEX "collection_sequences_state_createdAt_id_idx" ON "collection_sequences"("state", "createdAt", "id");

-- One open sequence per customer and currency (Prisma cannot express the WHERE; the schema notes it).
CREATE UNIQUE INDEX "collection_sequences_open_key" ON "collection_sequences"("organizationId", "customerId", "currency") WHERE "state" <> 'ENDED';

ALTER TABLE "collection_sequences" ADD CONSTRAINT "collection_sequences_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
