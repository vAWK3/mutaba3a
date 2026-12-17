-- MUT-2143 (ADR-639): the delivery note (תעודת משלוח, Tax Authority code 200). Alone in its own migration: Postgres
-- can't use a new enum value in the transaction that adds it (as MUT-662's payment request and MUT-1975's quote).
-- Rollback: an enum value can't be dropped; old code never writes or reads it (DEPLOYMENT note in before-release.md).
ALTER TYPE "IssuedDocType" ADD VALUE 'DELIVERY_NOTE';
