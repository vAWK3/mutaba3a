-- MUT-726 (epic MUT-713, ADR-513 d5): where a Tax Authority connect started from Malafat may send the browser back
-- (origins, set by the operator). Additive: one column with a constant default (catalog-only, no rewrite).
ALTER TABLE "integrations" ADD COLUMN IF NOT EXISTS "returnHosts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
