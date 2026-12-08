-- MUT-1242 (epic MUT-1238, ADR-477): reply by email. A message keeps the Message-ID it came from (never stored twice),
-- and a thread opened by mail whose sender did not match its reply token is flagged.
ALTER TABLE "support_threads" ADD COLUMN "unverifiedSender" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "support_messages" ADD COLUMN "externalId" VARCHAR(300);
CREATE UNIQUE INDEX "support_messages_externalId_key" ON "support_messages"("externalId");
