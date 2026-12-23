-- MUT-1391 (epic MUT-432): lines an agent sent (MCP) wait as a statement read with no file, seen by their sender only.
-- Additive: every existing read is an 'upload'. No backfill.
ALTER TABLE "bank_statement_reads" ADD COLUMN "source" VARCHAR(8) NOT NULL DEFAULT 'upload';
ALTER TABLE "bank_statement_reads" ADD COLUMN "openedAt" TIMESTAMP(3);
ALTER TABLE "bank_statement_reads" ADD COLUMN "pushedAt" TIMESTAMP(3);

-- The sender's own reviews (To review, list_reviews, the same lines sent again). Partial: Prisma's schema cannot name it.
CREATE INDEX "bank_statement_reads_agent_sender_idx" ON "bank_statement_reads" ("uploadedByUserId") WHERE "source" = 'agent';
