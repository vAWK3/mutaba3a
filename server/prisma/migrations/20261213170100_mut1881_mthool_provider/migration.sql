-- MUT-1881 (ADR-543): Mthool is a partner app. A new enum value is only usable after this transaction commits, so the
-- column that defaults to the existing value sits in the next migration.
ALTER TYPE "IntegrationProvider" ADD VALUE IF NOT EXISTS 'MTHOOL';
