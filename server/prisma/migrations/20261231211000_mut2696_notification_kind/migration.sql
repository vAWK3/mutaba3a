-- MUT-2696 (epic MUT-1840, ADR-817): `document_request_answered` is 25 characters, one more than the bell's kind took.
-- Wider only: Postgres changes the catalog and rewrites no row or index, and the running server is not affected.
-- Rollback: delete the rows of that kind, then set it back to VARCHAR(24).
ALTER TABLE "notification_events" ALTER COLUMN "kind" SET DATA TYPE VARCHAR(40);
