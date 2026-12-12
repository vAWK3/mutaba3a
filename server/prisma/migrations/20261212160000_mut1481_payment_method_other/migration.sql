-- MUT-1481 (ADR-534): OTHER as a payment method (e.g. Bit; an issued document's payment line names it in `reference`).
-- Additive enum value only, in its own migration (PATTERNS: a new enum value gets its own migration): no row changes,
-- and nothing here uses it. Forward-only: the value stays on a revert.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'OTHER';
