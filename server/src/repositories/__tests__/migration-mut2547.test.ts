import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-2547: additive. One nullable column on the receipts and on the invoice copies, and a partial index over the marked rows. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261224180000_mut2547_unassigned/migration.sql'), 'utf8');
const statements = sql.split('\n').filter((line) => line.trim() && !line.trim().startsWith('--'));

describe('MUT-2547 migration (additive)', () => {
  it('adds two nullable columns and their partial indexes, and changes no row', () => {
    expect(statements).toHaveLength(4);
    expect(statements.slice(0, 2)).toEqual(['ALTER TABLE "expense_receipts" ADD COLUMN "unknownAt" TIMESTAMP(3);', 'ALTER TABLE "income_invoices" ADD COLUMN "unknownAt" TIMESTAMP(3);']);
    for (const s of statements.slice(2)) expect(s).toMatch(/^CREATE INDEX .* WHERE "unknownAt" IS NOT NULL;$/);
  });

  it('matches the Prisma models', () => {
    const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');
    for (const model of ['ExpenseReceipt', 'IncomeInvoice']) expect(new RegExp(`model ${model} \\{[\\s\\S]*?\\n\\}`).exec(schema)?.[0]).toMatch(/unknownAt\s+DateTime\?/);
  });
});
