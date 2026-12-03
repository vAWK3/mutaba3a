-- MUT-312 (firm-books §9, ADR-099 amendment "close"): a firm's month close watermark. Additive: one nullable column
-- and its shape CHECK. Null everywhere, so nothing is closed until an owner or bookkeeper closes a month (rolling
-- deploy safe: old code never reads it).
-- Rollback: ALTER TABLE "organizations" DROP CONSTRAINT "organizations_closed_through_month_check", DROP COLUMN "closedThroughMonth";

ALTER TABLE "organizations" ADD COLUMN "closedThroughMonth" VARCHAR(7);

ALTER TABLE "organizations" ADD CONSTRAINT "organizations_closed_through_month_check"
  CHECK ("closedThroughMonth" IS NULL OR "closedThroughMonth" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
