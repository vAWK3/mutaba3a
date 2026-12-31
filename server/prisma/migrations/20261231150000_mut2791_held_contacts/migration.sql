-- MUT-2791: phone, email and website of a business that has no invoicing details yet (those need a legal name, a type
-- and a number). Additive and nullable: the server before this one neither reads nor writes them.
-- Rollback: ALTER TABLE "organizations" DROP COLUMN "heldPhone", DROP COLUMN "heldEmail", DROP COLUMN "heldWebsite";
ALTER TABLE "organizations" ADD COLUMN "heldPhone" VARCHAR(40), ADD COLUMN "heldEmail" VARCHAR(200), ADD COLUMN "heldWebsite" VARCHAR(200);
