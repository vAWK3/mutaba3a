-- MUT-1468 (epic MUT-1402): how an expense was paid, the profile's default bill due days, and a bill's allocation
-- number. Additive: three columns, two CHECKs and one backfill of the new column. No existing value changes.

-- An expense's payment answer; null = not answered. A bill payment's posted expense carries its payment's method.
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "paidWith" "PaymentMethod";

-- A bill's due date defaults to its date plus this many days (Basel, 2026-12-08: 30, the owner can change it).
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "billTermDays" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_bill_term_days_range" CHECK ("billTermDays" BETWEEN 0 AND 365);

-- The supplier invoice's allocation number (מספר הקצאה) travels with an expense made into a bill, then onto what its
-- payments post. Nine digits, as on expenses (MUT-557).
ALTER TABLE "bills" ADD COLUMN IF NOT EXISTS "allocationNumber" VARCHAR(9);
ALTER TABLE "bills" ADD CONSTRAINT "bills_allocation_number_digits" CHECK ("allocationNumber" IS NULL OR "allocationNumber" ~ '^[0-9]{9}$');

-- Bill payments are never edited (reversed whole), so the method copied onto what they posted never drifts.
UPDATE "expenses" e SET "paidWith" = bp."method"
FROM "bill_payments" bp
WHERE e."billPaymentId" = bp."id" AND e."paidWith" IS NULL;
