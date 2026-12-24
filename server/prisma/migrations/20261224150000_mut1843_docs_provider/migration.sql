-- MUT-1843 (ADR-755): Makhzan (DOCS) is a partner app. A new enum value is only usable after this transaction commits, so it
-- stands alone. It cannot be rolled back; nothing writes it while PARTNER_APPS is off.
ALTER TYPE "IntegrationProvider" ADD VALUE IF NOT EXISTS 'DOCS';
