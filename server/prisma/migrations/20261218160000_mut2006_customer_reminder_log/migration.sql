-- MUT-2006 (epic MUT-2005, amends ADR-630 d7): the history of customer reminders, per currency. Additive: a new table,
-- empty, no backfill; the older revision never reads it. No message text is kept, only who, when, the channel, the
-- currency, the language the message was in and the receivables it listed (ids, no foreign keys).
-- Rollback: DROP TABLE "customer_reminder_log";

CREATE TABLE "customer_reminder_log" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "receivableIds" UUID[],
    "channel" VARCHAR(16) NOT NULL,
    "messageLanguage" VARCHAR(2) NOT NULL,
    "remindedAt" TIMESTAMP(3) NOT NULL,
    "remindedByUserId" UUID,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "customer_reminder_log_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_reminder_log_channel_check" CHECK ("channel" IN ('WHATSAPP', 'EMAIL', 'COPY', 'DOCUMENT_EMAIL'))
);

CREATE INDEX "customer_reminder_log_organizationId_customerId_currency_remindedAt_idx" ON "customer_reminder_log"("organizationId", "customerId", "currency", "remindedAt" DESC);

ALTER TABLE "customer_reminder_log" ADD CONSTRAINT "customer_reminder_log_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
