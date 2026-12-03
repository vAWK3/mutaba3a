import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1059 (epic MUT-1055): the expense's printed time is one additive nullable column, so a rolling deploy's old
 * revision (which knows no such column) keeps working. Reads the files, no database.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261203101000_mut1059_expense_occurred_time/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1059 migration', () => {
  it('adds one nullable column and a shape check, and nothing destructive', () => {
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "occurredTime" VARCHAR\(5\)(?!\s+NOT NULL)/);
    expect(statements).toMatch(/CHECK \("occurredTime" IS NULL OR/);
    expect(statements).not.toMatch(/NOT NULL|DROP |ALTER COLUMN|RENAME|DELETE|UPDATE /i);
  });

  it('matches the Prisma model', () => {
    const model = /model Expense \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/occurredTime\s+String\?\s+@db\.VarChar\(5\)/);
  });
});
