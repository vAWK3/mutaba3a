-- MUT-1639 (ADR-501, epic MUT-1402): who issued a card. Additive: one nullable column (metadata-only, no rewrite, no
-- backfill) and one CHECK every existing row already satisfies (all null). CARD accounts only; never a number.
ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "issuer" VARCHAR(40);
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_issuer_card_only" CHECK ("issuer" IS NULL OR "kind" = 'CARD');
