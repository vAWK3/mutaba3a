import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1468 (epic MUT-1402): additive. Three columns (an expense's payment answer, a profile's bill due days, a bill's
 * allocation number), their CHECKs, and one backfill that only fills the new column on bill payments' expenses.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261208160000_mut1468_paid_with_bill_term_days';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1468 migration (additive)', () => {
  it('adds the three columns and their CHECKs, and drops or renames nothing', () => {
    expect(statements).toMatch(/ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "paidWith" "PaymentMethod";/);
    expect(statements).toMatch(/ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "billTermDays" INTEGER NOT NULL DEFAULT 30;/);
    expect(statements).toMatch(/CHECK \("billTermDays" BETWEEN 0 AND 365\)/);
    expect(statements).toMatch(/ALTER TABLE "bills" ADD COLUMN IF NOT EXISTS "allocationNumber" VARCHAR\(9\);/);
    expect(statements).toMatch(/CHECK \("allocationNumber" IS NULL OR "allocationNumber" ~ '\^\[0-9\]\{9\}\$'\)/);
    expect(statements).not.toMatch(/DROP |RENAME|DELETE |INSERT |SET NOT NULL|DROP NOT NULL/i);
  });

  it('the one UPDATE only fills paidWith, from the bill payment that posted the expense', () => {
    const updates = statements.match(/UPDATE[\s\S]*?;/g) ?? [];
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatch(/UPDATE "expenses" e SET "paidWith" = bp."method"/);
    expect(updates[0]).toMatch(/e."billPaymentId" = bp."id" AND e."paidWith" IS NULL/);
  });

  it('runs after MUT-1448 and matches the Prisma models', () => {
    expect(NAME > '20261208140000_mut1448_card_cheque_methods').toBe(true);
    expect(/model Expense \{[\s\S]*?\n\}/.exec(schema)?.[0]).toMatch(/paidWith\s+PaymentMethod\?/);
    expect(/model Organization \{[\s\S]*?\n\}/.exec(schema)?.[0]).toMatch(/billTermDays\s+Int\s+@default\(30\)/);
    expect(/model Bill \{[\s\S]*?\n\}/.exec(schema)?.[0]).toMatch(/allocationNumber\s+String\?\s+@db\.VarChar\(9\)/);
  });
});
