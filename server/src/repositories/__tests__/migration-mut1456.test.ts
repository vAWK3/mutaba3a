import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1456 (ADR-475): a project's customer and currency become optional (the migration, which changes no row).
 * MUT-2470: groups stay groups (events); the step that turned them into projects is gone.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const FIELDS_MIGRATION = '20261208120000_mut1456_project_fields';
const TARGET = readdirSync(MIGRATIONS).find((d) => d.endsWith('_mut1456_projects_optional_customer'))!;
const migrationSql = readFileSync(join(MIGRATIONS, TARGET, 'migration.sql'), 'utf8');
const statementsOf = (sql: string) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');

describe('MUT-1456 migration text', () => {
  it('only relaxes two columns and adds the no-customer name index; it writes no row and deletes nothing', () => {
    const statements = statementsOf(migrationSql);
    expect(statements).toMatch(/ALTER COLUMN "customerId" DROP NOT NULL/);
    expect(statements).toMatch(/ALTER COLUMN "currency" DROP NOT NULL/);
    expect(statements).toMatch(/CREATE UNIQUE INDEX "projects_no_customer_name_key" ON "projects" \("organizationId", lower\("name"\)\) WHERE "customerId" IS NULL AND "archivedAt" IS NULL/);
    expect(statements).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP TABLE|DROP COLUMN|DO \$\$)\b/);
  });

  it('runs after the fields migration', () => {
    const dirs = migrationDirs();
    expect(dirs.indexOf(TARGET)).toBeGreaterThan(dirs.indexOf(FIELDS_MIGRATION));
  });
});

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
