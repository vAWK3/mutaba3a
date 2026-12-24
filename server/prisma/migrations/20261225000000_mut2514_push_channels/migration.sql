-- MUT-2514 (epic MUT-2509, ADR-772): whether a phone's app has the Android channels its pushes name.
-- Additive: one column with a constant default (no table rewrite). No backfill: a phone says so when it next registers.
-- Rollback: ALTER TABLE "push_devices" DROP COLUMN "channels";

ALTER TABLE "push_devices" ADD COLUMN "channels" BOOLEAN NOT NULL DEFAULT false;
