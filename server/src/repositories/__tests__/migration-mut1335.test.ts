import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ISO_DAY } from '../../receipts/facts.js';

/**
 * MUT-1335 (ADR-463): the receipt invoice date is additive (a rolling deploy's old revision never names it), kept by
 * triggers on the three tables whose writes change it, and backfilled by the receipt trigger itself. Reads the files,
 * no database; the store contract (memory and test:db) checks the behaviour.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261206230000_mut1335_receipt_invoice_on/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1335 migration', () => {
  it('adds one nullable column and one index, and drops or narrows nothing', () => {
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "invoiceOn" VARCHAR\(10\);/);
    expect(statements).not.toMatch(/SET NOT NULL|\) NOT NULL|DROP |ALTER COLUMN|RENAME|DELETE /i);
    expect(statements.match(/CREATE INDEX IF NOT EXISTS/g)).toHaveLength(1);
  });

  it('keeps it by triggers on receipts, expenses and bills, and backfills through the receipt trigger', () => {
    expect(statements).toMatch(/BEFORE INSERT OR UPDATE OF "expenseId", "billId", "suggested", "invoiceOn" ON "expense_receipts"/);
    expect(statements).toMatch(/AFTER UPDATE OF "occurredOn", "deletedAt", "organizationId" ON "expenses"/);
    expect(statements).toMatch(/AFTER UPDATE OF "issueDate", "deletedAt" ON "bills"/);
    expect(statements).toMatch(/UPDATE "expense_receipts" SET "expenseId" = "expenseId";/);
  });

  it('reads a day with the same pattern as receiptInvoiceOn', () => {
    const pattern = /read ~ '([^']+)'/.exec(statements)?.[1];
    expect(pattern).toBe(ISO_DAY.source.replaceAll('\\d', '[0-9]'));
  });

  it('matches the Prisma model', () => {
    const model = /model ExpenseReceipt \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/invoiceOn\s+String\?\s+@db\.VarChar\(10\)/);
    expect(model).toMatch(/@@index\(\[organizationId, invoiceOn, createdAt\]\)/);
  });
});
