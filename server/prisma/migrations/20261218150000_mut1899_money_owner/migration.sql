-- MUT-1899 (ADR-649 d7): the operator's per-profile switch "MTB3A owns the money" on a Malafat-synced profile. Additive:
-- one nullable column on "organizations" (metadata-only, no rewrite, no backfill). Every existing row reads NULL, which is
-- Malafat's ledger, exactly as before.
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "moneyOwnerMtb3aAt" TIMESTAMP(3);
