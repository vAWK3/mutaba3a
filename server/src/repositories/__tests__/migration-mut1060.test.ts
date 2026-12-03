import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-1060 (epic MUT-1055): four new tables, additive, so a rolling deploy's old revision ignores them. Reads the files, no database. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261205010000_mut1060_books_check/migration.sql'), 'utf8');
const body = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1060 migration', () => {
  it('creates the four books-check tables and alters only them', () => {
    expect(body.match(/CREATE TABLE "(\w+)"/g)).toEqual(['CREATE TABLE "books_check_runs"', 'CREATE TABLE "books_check_findings"', 'CREATE TABLE "books_check_dismissals"', 'CREATE TABLE "books_check_fix_alls"']);
    for (const m of body.matchAll(/ALTER TABLE "(\w+)"/g)) expect(m[1]).toMatch(/^books_check_/);
    expect(body).not.toMatch(/DROP |^\s*UPDATE |DELETE FROM/im);
  });

  it('keeps one run per upload batch with a partial unique index', () => {
    expect(body).toMatch(/CREATE UNIQUE INDEX "books_check_runs_organizationId_uploadBatchId_key" ON "books_check_runs"\("organizationId", "uploadBatchId"\) WHERE "uploadBatchId" IS NOT NULL/);
  });

  it('matches the Prisma models', () => {
    for (const [model, table] of [
      ['BooksCheckRun', 'books_check_runs'],
      ['BooksCheckFinding', 'books_check_findings'],
      ['BooksCheckDismissal', 'books_check_dismissals'],
      ['BooksCheckFixAll', 'books_check_fix_alls'],
    ]) {
      expect(new RegExp(`model ${model} \\{[\\s\\S]*?@@map\\("${table}"\\)`).test(schema), model).toBe(true);
    }
    expect(schema).toMatch(/@@id\(\[organizationId, subjectKey\]\)/);
  });
});
