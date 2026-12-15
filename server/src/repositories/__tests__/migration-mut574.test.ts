import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-574 phase 2 (ADR-629): additive. Four columns on expenses for the last allocation check (outcome, reason, the
 * fields that differ, when) and one CHECK. No number, VAT number or amount is stored; nothing existing changes.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261215200000_mut574_expense_allocation_check';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-574 phase 2 migration (additive)', () => {
  it('adds four nullable-or-empty columns to expenses and drops or rewrites nothing', () => {
    expect(statements).toMatch(/ALTER TABLE "expenses" ADD COLUMN "allocationCheckStatus" VARCHAR\(16\),/);
    expect(statements).toMatch(/ADD COLUMN "allocationCheckReason" VARCHAR\(16\),/);
    expect(statements).toMatch(/ADD COLUMN "allocationCheckFields" TEXT\[\] NOT NULL DEFAULT ARRAY\[\]::TEXT\[\],/);
    expect(statements).toMatch(/ADD COLUMN "allocationCheckedAt" TIMESTAMP\(3\);/);
    expect(statements).not.toMatch(/DROP |RENAME|DELETE |INSERT |UPDATE |SET NOT NULL|DROP NOT NULL/i);
  });

  it('stores only outcomes: the CHECK names the statuses and the four field names, and no column holds a number', () => {
    expect(statements).toContain(`"allocationCheckStatus" IN ('checked', 'mismatch', 'couldnt_check')`);
    expect(statements).toContain(`"allocationCheckFields" <@ ARRAY['issuer', 'amount', 'vat', 'date']::TEXT[]`);
    expect(statements).not.toMatch(/Minor|vatNumber|"allocationCheckNumber"/);
  });

  it('runs after the newest migration before it and matches the Prisma model', () => {
    expect(NAME > '20261214190000_mut2004_hold_entry').toBe(true);
    const expense = /model Expense \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(expense).toMatch(/allocationCheckStatus\s+String\?\s+@db\.VarChar\(16\)/);
    expect(expense).toMatch(/allocationCheckReason\s+String\?\s+@db\.VarChar\(16\)/);
    expect(expense).toMatch(/allocationCheckFields\s+String\[\]\s+@default\(\[\]\)/);
    expect(expense).toMatch(/allocationCheckedAt\s+DateTime\?/);
  });
});
