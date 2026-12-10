import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PURGE_PROFILE_TABLES, PURGE_UNKEYED_USER_COLUMNS } from '../prisma-purge-tables.js';

/**
 * MUT-1472 (epic MUT-1402, ADR-482): additive. One enum, one table (last 4 digits only, by CHECK), its partial unique
 * indexes, and five nullable RESTRICT foreign keys. Nothing existing changes.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261208180000_mut1472_payment_accounts';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1472 migration (additive)', () => {
  it('creates the enum and the table with no column for a full number, an expiry or a CVV', () => {
    expect(statements).toMatch(/CREATE TYPE "PaymentAccountKind" AS ENUM \('CARD', 'BANK'\);/);
    expect(statements).toMatch(/CREATE TABLE "payment_accounts"/);
    expect(statements).toMatch(/"tail" CHAR\(4\) NOT NULL/);
    expect(statements).not.toMatch(/number|expir|cvv|cvc|pan"/i);
  });

  it('only 4 digits are ever stored, a bank code only on a bank account', () => {
    expect(statements).toMatch(/CHECK \("tail" ~ '\^\[0-9\]\{4\}\$'\)/);
    expect(statements).toMatch(/CHECK \("bankCode" IS NULL OR \("kind" = 'BANK' AND "bankCode" ~ '\^\[0-9\]\{1,3\}\$'\)\)/);
  });

  it('one live account per kind, bank code and tail, and one live default per kind', () => {
    expect(statements).toMatch(/CREATE UNIQUE INDEX "payment_accounts_live_tail_key" ON "payment_accounts"\("organizationId", "kind", COALESCE\("bankCode", ''\), "tail"\) WHERE "archivedAt" IS NULL;/);
    expect(statements).toMatch(/CREATE UNIQUE INDEX "payment_accounts_live_default_key" ON "payment_accounts"\("organizationId", "kind"\) WHERE "isDefault" AND "archivedAt" IS NULL;/);
  });

  it('adds a nullable RESTRICT paymentAccountId to the five tables that name an account, and drops or rewrites nothing', () => {
    for (const table of ['expenses', 'bill_payments', 'payments', 'bank_statement_reads', 'bank_statement_confirms']) {
      expect(statements).toContain(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "paymentAccountId" UUID;`);
      expect(statements).toContain(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_paymentAccountId_fkey" FOREIGN KEY ("paymentAccountId") REFERENCES "payment_accounts"("id") ON DELETE RESTRICT`);
    }
    // `ON DELETE RESTRICT ON UPDATE CASCADE` is the foreign keys' own clause, not a write.
    expect(statements.replace(/ON DELETE \w+ ON UPDATE \w+/g, '')).not.toMatch(/DROP |RENAME|DELETE |INSERT |UPDATE |SET NOT NULL|DROP NOT NULL/i);
  });

  it('runs after MUT-1468 and matches the Prisma models', () => {
    expect(NAME > '20261208160000_mut1468_paid_with_bill_term_days').toBe(true);
    expect(/model PaymentAccount \{[\s\S]*?\n\}/.exec(schema)?.[0]).toMatch(/tail\s+String\s+@db\.Char\(4\)/);
    for (const model of ['Expense', 'BillPayment', 'Payment', 'BankStatementRead', 'BankStatementConfirm']) {
      expect(new RegExp(`model ${model} \\{[\\s\\S]*?\\n\\}`).exec(schema)?.[0], model).toMatch(/paymentAccountId\s+String\?\s+@db\.Uuid/);
    }
  });

  it('a deleted profile’s accounts go after every row that names one; who added one is anonymized', () => {
    const at = (t: string) => (PURGE_PROFILE_TABLES as readonly string[]).indexOf(t);
    expect(at('payment_accounts')).toBeGreaterThan(-1);
    for (const t of ['expenses', 'bill_payments', 'payments', 'bank_statement_reads', 'bank_statement_confirms']) expect(at('payment_accounts'), t).toBeGreaterThan(at(t));
    expect(PURGE_UNKEYED_USER_COLUMNS).toContain('payment_accounts.createdByUserId');
  });
});
