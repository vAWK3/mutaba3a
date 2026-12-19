-- MUT-1956 (S3b, epic MUT-566, ADR-705): a Received the person skipped the customer for (a private sale) waits in To issue
-- and Issue all may issue it. ADDITIVE ONLY: one boolean column with a constant default (Postgres 11+ adds it without a
-- table rewrite); no backfill, no index (dueInputs reads the profile's undocumented payments already).
ALTER TABLE "payments" ADD COLUMN "privateSale" BOOLEAN NOT NULL DEFAULT false;
