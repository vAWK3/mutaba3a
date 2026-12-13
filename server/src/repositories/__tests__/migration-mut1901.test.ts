import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PURGE_PROFILE_TABLES, PURGE_UNKEYED_USER_COLUMNS } from '../prisma-purge-tables.js';

/** MUT-1901 (epic MUT-1884): additive. Four tables, their CHECKs and partial unique indexes, and the lock trigger. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261213160000_mut1901_form101/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

describe('MUT-1901 migration (additive)', () => {
  it('creates the four tables and touches no existing one', () => {
    for (const table of ['form101_versions', 'form101_children', 'form101_attachments', 'form101_invitations']) expect(statements).toContain(`CREATE TABLE "${table}"`);
    expect(statements).not.toMatch(/DROP (TABLE|COLUMN)|ALTER TABLE "(?!form101_)/);
  });

  it('numbers versions uniquely per employee and year, and indexes the review queue', () => {
    expect(statements).toContain('CREATE UNIQUE INDEX "form101_versions_employeeId_taxYear_versionNo_key" ON "form101_versions"("employeeId", "taxYear", "versionNo");');
    expect(statements).toContain('CREATE INDEX "form101_versions_organizationId_status_idx" ON "form101_versions"("organizationId", "status");');
  });

  it('closes the status set, one live invitation per employee and year, one document per kind and row', () => {
    expect(statements).toContain(`CHECK ("status" IN ('DRAFT', 'EMPLOYEE_SIGNED', 'ACCEPTED', 'REJECTED'))`);
    expect(statements).toContain('ON "form101_invitations"("employeeId", "taxYear") WHERE "revokedAt" IS NULL;');
    expect(statements).toContain('ON "form101_attachments"("versionId", "kind", COALESCE("row", -1));');
  });

  it('a trigger keeps a locked version’s data, parts and declaration', () => {
    expect(statements).toMatch(/CREATE TRIGGER "form101_versions_locked" BEFORE UPDATE ON "form101_versions"/);
    expect(statements).toMatch(/OLD\."status" <> 'DRAFT'/);
    for (const column of ['data', 'confirmedParts', 'declarationText', 'declarationHash']) expect(statements).toContain(`NEW."${column}" IS DISTINCT FROM OLD."${column}"`);
  });

  it('stores no plaintext personal column: the contact and the children are sealed', () => {
    expect(statements).toContain('"contactSealed" TEXT NOT NULL');
    expect(statements).toContain('"sealed" TEXT NOT NULL');
    expect(statements).not.toMatch(/"(idNumber|firstName|lastName|phone|email|mobile)"/);
  });

  it('the purge catalog names the tables (before the directory table) and the plain user columns', () => {
    const tables = PURGE_PROFILE_TABLES as readonly string[];
    for (const table of ['form101_children', 'form101_attachments', 'form101_versions', 'form101_invitations']) expect(tables.indexOf(table)).toBeLessThan(tables.indexOf('directory_employees'));
    expect(tables.indexOf('form101_children')).toBeLessThan(tables.indexOf('form101_versions'));
    expect(PURGE_UNKEYED_USER_COLUMNS).toEqual(expect.arrayContaining(['form101_versions.createdByUserId', 'form101_versions.reviewedByUserId', 'form101_invitations.createdByUserId']));
  });
});
