-- MUT-2043 (epic MUT-2041, ADR-630): when a customer was last reminded to pay, so the business Home's overdue card
-- hides for 3 days after a Remind and comes back if the customer still hasn't paid (Basel, 2026-12-16).
-- Additive: a new table, empty, no backfill; the older revision never reads it. No message, channel or amount is kept.
-- Rollback: DROP TABLE "customer_reminders";

CREATE TABLE "customer_reminders" (
    "customerId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "remindedAt" TIMESTAMP(3) NOT NULL,
    "remindedByUserId" UUID,

    CONSTRAINT "customer_reminders_pkey" PRIMARY KEY ("customerId")
);

CREATE INDEX "customer_reminders_organizationId_idx" ON "customer_reminders"("organizationId");

ALTER TABLE "customer_reminders" ADD CONSTRAINT "customer_reminders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
