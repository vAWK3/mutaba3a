-- MUT-365 (prices on the site): the plan a person chose on the website or the /signup picker rides the SIGNUP link,
-- so the portal opens Billing › Subscribe on it once setup is done. Additive: two nullable columns and one CHECK; an
-- old revision (rolling deploy) neither reads nor writes them.
--
-- "wantedPlan"   solo | business | firm (Starter is no wish)
-- "wantedPeriod" month | year
--
-- Rollback: DROP CONSTRAINT "account_setup_tokens_wanted_plan_check"; then the two columns.

ALTER TABLE "account_setup_tokens" ADD COLUMN IF NOT EXISTS "wantedPlan" VARCHAR(16);
ALTER TABLE "account_setup_tokens" ADD COLUMN IF NOT EXISTS "wantedPeriod" VARCHAR(8);

ALTER TABLE "account_setup_tokens" DROP CONSTRAINT IF EXISTS "account_setup_tokens_wanted_plan_check";
ALTER TABLE "account_setup_tokens" ADD CONSTRAINT "account_setup_tokens_wanted_plan_check" CHECK (
  ("wantedPlan" IS NULL AND "wantedPeriod" IS NULL)
  OR ("purpose" = 'SIGNUP' AND "wantedPlan" IN ('solo', 'business', 'firm') AND "wantedPeriod" IN ('month', 'year'))
);
