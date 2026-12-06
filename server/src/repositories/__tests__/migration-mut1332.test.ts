import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-1332 (ADR-462): the thumbnail columns are additive, follow MUT-1335's receipts migration, and the backfill has its partial index. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261206240000_mut1332_receipt_thumbnails/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1332 migration', () => {
  it('adds three nullable columns and one partial index, and nothing destructive', () => {
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "thumbnailKey" TEXT;/);
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "thumbnailStatus" VARCHAR\(12\);/);
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "thumbnailAt" TIMESTAMP\(3\);/);
    expect(statements).toMatch(/CREATE INDEX IF NOT EXISTS "expense_receipts_thumbnail_backlog_idx"[\s\S]*WHERE "scanStatus" = 'CLEAN' AND "thumbnailStatus" IS NULL/);
    expect(statements).not.toMatch(/SET NOT NULL|\) NOT NULL|DROP |ALTER COLUMN|RENAME|DELETE |UPDATE /i);
  });

  it('runs after MUT-1335 and matches the Prisma model', () => {
    expect('20261206240000_mut1332_receipt_thumbnails' > '20261206230000_mut1335_receipt_invoice_on').toBe(true);
    const model = /model ExpenseReceipt \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/thumbnailKey\s+String\?\n/);
    expect(model).toMatch(/thumbnailStatus\s+String\?\s+@db\.VarChar\(12\)/);
    expect(model).toMatch(/thumbnailAt\s+DateTime\?/);
  });
});
