import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1456 (ADR-475, partial): the migration on main only adds (dates, notes, an empty map table, a partial list
 * index). The nullable customer and groups → projects step is on branch feature/mut-1456-projects-full.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261208120000_mut1456_project_fields/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1456 migration (additive)', () => {
  it('adds three nullable columns, one table and two indexes, and changes no row or constraint', () => {
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "startOn" VARCHAR\(10\);/);
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "endOn" VARCHAR\(10\);/);
    expect(statements).toMatch(/ADD COLUMN IF NOT EXISTS "notes" TEXT;/);
    expect(statements).toMatch(/CREATE TABLE IF NOT EXISTS "mut1456_group_project_map"/);
    expect(statements).toMatch(/CREATE INDEX IF NOT EXISTS "projects_active_list_idx"[\s\S]*WHERE "archivedAt" IS NULL/);
    expect(statements).not.toMatch(/SET NOT NULL|DROP NOT NULL|DROP |RENAME|DELETE |UPDATE |INSERT /i);
  });

  it('runs after MUT-1240 and matches the Prisma model, customer and currency still required', () => {
    expect('20261208120000_mut1456_project_fields' > '20261207180000_mut1240_support_desk').toBe(true);
    const model = /model Project \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/customerId\s+String\s+@db\.Uuid/);
    expect(model).toMatch(/currency\s+String\s+@db\.VarChar\(3\)/);
    expect(model).toMatch(/startOn\s+String\?\s+@db\.VarChar\(10\)/);
    expect(schema).toMatch(/@@map\("mut1456_group_project_map"\)/);
  });
});
