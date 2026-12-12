import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-1361 (ADR-536): additive. One nullable JSONB column on the statement reads for the AI's answer. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261212160000_mut1361_statement_ai_suggestions';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1361 migration (additive)', () => {
  it('adds one nullable JSONB column and drops or rewrites nothing', () => {
    expect(statements.trim()).toBe('ALTER TABLE "bank_statement_reads" ADD COLUMN "aiSuggestions" JSONB;');
  });

  it('matches the Prisma model', () => {
    expect(/model BankStatementRead \{[\s\S]*?\n\}/.exec(schema)?.[0]).toMatch(/aiSuggestions\s+Json\?/);
  });
});
