-- MUT-2275: Undo of a reminder restores the link's previous ways to pay, window and language. Additive, nullable.
ALTER TABLE "customer_reminder_log" ADD COLUMN "prevLinkState" JSONB;
