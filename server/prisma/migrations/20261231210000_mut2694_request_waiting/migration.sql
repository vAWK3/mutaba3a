-- MUT-2694: when the asking office first opened a document it was sent, and when it first saw that a request was declined.
-- Additive and nullable: the server before this one neither reads nor writes them. What came before counts as seen.
-- Rollback: ALTER TABLE "document_request_files" DROP COLUMN "firstOpenedAt"; ALTER TABLE "document_requests" DROP COLUMN "declineSeenAt";
ALTER TABLE "document_request_files" ADD COLUMN "firstOpenedAt" TIMESTAMP(3);
ALTER TABLE "document_requests" ADD COLUMN "declineSeenAt" TIMESTAMP(3);
UPDATE "document_request_files" SET "firstOpenedAt" = (now() AT TIME ZONE 'UTC') WHERE "state" = 'STORED';
UPDATE "document_requests" SET "declineSeenAt" = (now() AT TIME ZONE 'UTC') WHERE "status" = 'DECLINED';
