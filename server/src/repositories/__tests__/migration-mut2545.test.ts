import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-2545: additive. Three nullable columns on the issued documents and two new tables; no row is changed, so the quotes there are read as round 1. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261224190000_mut2545_quote_rounds/migration.sql'), 'utf8');
const statements = sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);

describe('MUT-2545 migration (additive)', () => {
  it('only adds: nullable columns, a check they satisfy, two tables and their indexes', () => {
    expect(statements.map((s) => s.split(' ').slice(0, 2).join(' '))).toEqual(['ALTER TABLE', 'ALTER TABLE', 'CREATE TABLE', 'CREATE TABLE', 'CREATE UNIQUE', 'CREATE INDEX', 'CREATE INDEX', 'CREATE INDEX', 'ALTER TABLE', 'ALTER TABLE']);
    expect(statements[0]).toBe('ALTER TABLE "issued_documents" ADD COLUMN "quoteReplacesId" UUID, ADD COLUMN "quoteRootId" UUID, ADD COLUMN "quoteRound" INTEGER');
    expect(sql.replace(/^--.*$/gm, '')).not.toMatch(/\b(DROP|UPDATE "|DELETE FROM|INSERT)\b/);
  });

  it('matches the Prisma models', () => {
    const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');
    const model = (name: string) => new RegExp(`model ${name} \\{[\\s\\S]*?\\n\\}`).exec(schema)?.[0] ?? '';
    expect(model('IssuedDocument')).toMatch(/quoteReplacesId\s+String\?[\s\S]*quoteRootId\s+String\?[\s\S]*quoteRound\s+Int\?/);
    expect(model('QuoteChangeRequest')).toContain('@@map("quote_change_requests")');
    expect(model('QuoteDraft')).toContain('@@map("quote_drafts")');
  });
});
