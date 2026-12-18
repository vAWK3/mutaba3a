-- MUT-2057 (epic MUT-2005): a bounced cheque keeps why, when and what the bank charged. Additive; no backfill.
ALTER TABLE "cheques"
  ADD COLUMN "returnedOn" VARCHAR(10),
  ADD COLUMN "returnReasonCode" VARCHAR(8),
  ADD COLUMN "returnReasonNote" VARCHAR(120),
  ADD COLUMN "bankFeeMinor" BIGINT,
  ADD COLUMN "bankFeeCurrency" VARCHAR(3),
  ADD COLUMN "feeExpenseId" UUID;

ALTER TABLE "cheques" ADD CONSTRAINT "cheques_fee_pair" CHECK (("bankFeeMinor" IS NULL) = ("bankFeeCurrency" IS NULL) AND ("bankFeeMinor" IS NULL OR "bankFeeMinor" > 0));
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_return_only_bounced" CHECK (("returnedOn" IS NULL AND "returnReasonCode" IS NULL AND "returnReasonNote" IS NULL AND "bankFeeMinor" IS NULL AND "feeExpenseId" IS NULL) OR "state" = 'BOUNCED');
