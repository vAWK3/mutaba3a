import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1092 (epic MUT-1055): the receipt hash and batch columns are additive only, so a rolling deploy's old revision
 * (which knows neither column) keeps working, and MUT-1067 can share `contentSha256`. Reads the files, no database.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261203090000_mut1092_receipt_hash_batch/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1092 migration', () => {
  it('adds two nullable columns and two indexes, and nothing destructive', () => {
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "contentSha256" CHAR\(64\)/);
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "uploadBatchId" UUID/);
    expect(statements).not.toMatch(/NOT NULL|DROP |ALTER COLUMN|RENAME|DELETE|UPDATE /i);
    expect(statements.match(/CREATE INDEX IF NOT EXISTS/g)).toHaveLength(2);
  });

  it('matches the Prisma model', () => {
    const model = /model ExpenseReceipt \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/contentSha256\s+String\?\s+@db\.Char\(64\)/);
    expect(model).toMatch(/uploadBatchId\s+String\?\s+@db\.Uuid/);
    expect(model).toMatch(/@@index\(\[organizationId, contentSha256\]\)/);
    expect(model).toMatch(/@@index\(\[organizationId, uploadBatchId\]\)/);
  });
});
