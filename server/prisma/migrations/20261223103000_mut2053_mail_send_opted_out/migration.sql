-- MUT-2053 (epic MUT-2048, ADR-745): when the person turned a campaign mail off from the mail itself, on the last one they
-- got. The weekly guide's own switch (`users.mailPrefs.weeklyGuide`) carries no date, and Operator › Mail counts by date.
-- Additive: one nullable column. Rollback: ALTER TABLE "mail_sends" DROP COLUMN "optedOutAt";

ALTER TABLE "mail_sends" ADD COLUMN "optedOutAt" TIMESTAMP(3);
