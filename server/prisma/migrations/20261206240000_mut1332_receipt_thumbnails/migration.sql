-- MUT-1332 (epic MUT-1331, ADR-462): server-made receipt thumbnails. Additive: three nullable columns and one partial
-- index; an old revision (rolling deploy) neither reads nor writes them. Follows MUT-1335's receipts migration.
--
-- "thumbnailKey"    the WebP beside the original ("<storageKey>.thumb.webp"), set only when READY
-- "thumbnailStatus" READY | FAILED | UNSUPPORTED | TOO_LARGE (closed in code); NULL = not tried yet; every value is final
-- "thumbnailAt"     when it was settled
--
-- Rollback: DROP INDEX "expense_receipts_thumbnail_backlog_idx"; then the three columns (the objects stay in the
-- bucket under the receipt's prefix and go with the profile's deletion).

ALTER TABLE "expense_receipts" ADD COLUMN IF NOT EXISTS "thumbnailKey" TEXT;
ALTER TABLE "expense_receipts" ADD COLUMN IF NOT EXISTS "thumbnailStatus" VARCHAR(12);
ALTER TABLE "expense_receipts" ADD COLUMN IF NOT EXISTS "thumbnailAt" TIMESTAMP(3);

-- The read sweep's backfill: CLEAN receipts with no thumbnail yet, scanned longest ago first.
CREATE INDEX IF NOT EXISTS "expense_receipts_thumbnail_backlog_idx" ON "expense_receipts" ("scannedAt", "id")
  WHERE "scanStatus" = 'CLEAN' AND "thumbnailStatus" IS NULL AND "deletedAt" IS NULL AND "status" = 'READY';
