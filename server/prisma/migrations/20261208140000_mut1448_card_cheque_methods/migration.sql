-- MUT-1448 (ADR-480): card and cheque as payment methods, for bill payments and income payments. Additive enum values
-- only: no row changes, and a client that sends only CASH or BANK keeps working.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'CARD';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'CHEQUE';
