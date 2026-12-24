import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-2558: additive. One nullable column on the payments (the Confirm that linked a row to one) and its partial index. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261224170000_mut2558_payment_statement_link/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

describe('MUT-2558 migration (additive)', () => {
  it('adds one nullable uuid column and its index, and drops or rewrites nothing', () => {
    expect(statements.trim()).toBe(
      'ALTER TABLE "payments" ADD COLUMN "statementLinkConfirmId" UUID;\nCREATE INDEX "payments_statementLinkConfirmId_idx" ON "payments"("statementLinkConfirmId") WHERE "statementLinkConfirmId" IS NOT NULL;',
    );
  });

  it('matches the Prisma model', () => {
    const model = /model Payment \{[\s\S]*?\n\}/.exec(readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8'))?.[0];
    expect(model).toMatch(/statementLinkConfirmId\s+String\?\s+@db\.Uuid/);
  });
});
