import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-2431: additive. One new table for months of hours; no existing table or row is changed. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261225020000_mut2431_payroll_hours/migration.sql'), 'utf8');
const statements = sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);

describe('MUT-2431 migration (additive)', () => {
  it('only adds one table, its indexes, foreign keys and checks', () => {
    expect(statements[0]).toContain('CREATE TABLE "payroll_hours_filings"');
    for (const s of statements.slice(1)) expect(s).toMatch(/^(CREATE (UNIQUE )?INDEX "\w+" ON "payroll_hours_filings"|ALTER TABLE "payroll_hours_filings" ADD CONSTRAINT)/);
    expect(sql.replace(/^--.*$/gm, '')).not.toMatch(/\b(DROP|UPDATE "|DELETE FROM|INSERT)\b/);
  });

  it('one filing per employee and month, gone with the employee and the profile, orphaned by an ended accountant account', () => {
    expect(sql).toContain('CREATE UNIQUE INDEX "payroll_hours_filings_employeeId_month_key"');
    expect(sql).toMatch(/employeeId_fkey".*ON DELETE CASCADE/);
    expect(sql).toMatch(/organizationId_fkey".*ON DELETE CASCADE/);
    expect(sql).toMatch(/grantId_fkey".*ON DELETE SET NULL/);
  });

  it('the figures are one sealed column: no column is named after one', () => {
    const columns = [...statements[0]!.matchAll(/"(\w+)" (?:UUID|VARCHAR|TEXT|INTEGER|TIMESTAMP|"IntegrationProvider")/g)].map((m) => m[1]);
    expect(columns).toEqual(['id', 'organizationId', 'employeeId', 'month', 'provider', 'grantId', 'version', 'figuresSealed', 'figuresDigest', 'firstFiledAt', 'figuresAt', 'updatedAt', 'stateVersion', 'announcedState', 'announcedPayslipId', 'announcedPaidOn']);
  });
});
