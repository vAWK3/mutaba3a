import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-1831: additive. One nullable column on the receipts (the Confirm that approved one) and its index. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261212210000_mut1831_receipt_statement_confirm';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1831 migration (additive)', () => {
  it('adds one nullable uuid column and its index, and drops or rewrites nothing', () => {
    expect(statements.trim()).toBe(
      'ALTER TABLE "expense_receipts" ADD COLUMN "statementConfirmId" UUID;\nCREATE INDEX "expense_receipts_statementConfirmId_idx" ON "expense_receipts"("statementConfirmId");',
    );
  });

  it('matches the Prisma model', () => {
    const model = /model ExpenseReceipt \{[\s\S]*?\n\}/.exec(schema)?.[0];
    expect(model).toMatch(/statementConfirmId\s+String\?\s+@db\.Uuid/);
    expect(model).toMatch(/@@index\(\[statementConfirmId\]\)/);
  });
});
