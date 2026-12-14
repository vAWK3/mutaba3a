-- MUT-1975 (ADR-568): the quote (הצעת מחיר), a price offer with no Tax Authority code. Alone in its own migration:
-- Postgres can't use a new enum value in the transaction that adds it (as MUT-662's payment request).
-- Rollback: an enum value can't be dropped; old code never writes or reads it (DEPLOYMENT note in before-release.md).
ALTER TYPE "IssuedDocType" ADD VALUE 'QUOTE';
