-- contract-after: api@0.45.0
-- The column is still in use: this only makes it longer (24 to 40), and every revision since 0.45.0 works with the longer
-- column (release gate, WM-4).
-- Basel approved this line on 2027-01-01.
-- MUT-2696 (epic MUT-1840, ADR-817): `document_request_answered` is 25 characters, one more than the bell's kind took.
-- Wider only: Postgres changes the catalog and rewrites no row or index, and the running server is not affected.
-- Rollback: delete the rows of that kind, then set it back to VARCHAR(24).
ALTER TABLE "notification_events" ALTER COLUMN "kind" SET DATA TYPE VARCHAR(40);
