import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { clearanceOf, DERIVE_IL_CLEARANCES_SQL } from '../clearance.js';

/** MUT-924 (TD-351, ADR-552): the clearance a document writes, and the migration that derives it for the old ones. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261213200000_mut924_issued_document_clearances';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('clearanceOf', () => {
  it('an Israeli document with an allocation number clears as IL_ALLOCATION, with the number and its source', () => {
    expect(clearanceOf({ jurisdiction: 'IL', allocationNumber: '123456789', allocationSource: 'MANUAL' })).toEqual({ jurisdiction: 'IL', kind: 'IL_ALLOCATION', reference: '123456789', source: 'MANUAL' });
  });

  it('a number with no recorded source reads as API, like the document does', () => {
    expect(clearanceOf({ jurisdiction: 'IL', allocationNumber: '123456789', allocationSource: null })?.source).toBe('API');
  });

  it('no number, or a country with no pack, writes nothing', () => {
    expect(clearanceOf({ jurisdiction: 'IL', allocationNumber: null, allocationSource: null })).toBeNull();
    expect(clearanceOf({ jurisdiction: 'ZZ', allocationNumber: '123456789', allocationSource: 'API' })).toBeNull();
  });
});

describe('MUT-924 migration (additive)', () => {
  it('creates one table, INSERT-only like every issuing table, with no foreign keys, and drops or changes nothing', () => {
    expect(statements).toMatch(/CREATE TABLE "issued_document_clearances"/);
    expect(statements).toMatch(/CREATE UNIQUE INDEX "issued_document_clearances_documentId_kind_key" ON "issued_document_clearances"\("documentId", "kind"\);/);
    expect(statements).toMatch(/CREATE TRIGGER "issued_document_clearances_immutable" BEFORE UPDATE OR DELETE/);
    expect(statements).toMatch(/CREATE TRIGGER "issued_document_clearances_no_truncate" BEFORE TRUNCATE/);
    expect(statements).not.toMatch(/REFERENCES|FOREIGN KEY|DROP |RENAME|DELETE FROM|UPDATE "|ALTER TABLE/i);
  });

  it('its one INSERT is the derive post-roll re-runs, and it is safe to re-run', () => {
    const inserts = statements.match(/INSERT INTO "issued_document_clearances"[\s\S]*?;/g) ?? [];
    expect(inserts).toHaveLength(1);
    expect(inserts[0]!.replace(/;$/, '')).toBe(DERIVE_IL_CLEARANCES_SQL);
    expect(DERIVE_IL_CLEARANCES_SQL).toMatch(/ON CONFLICT \("documentId", "kind"\) DO NOTHING/);
  });

  it('runs after the previous migration and matches the Prisma model', () => {
    expect(NAME > '20261213180000_mut1599_issued_document_notes').toBe(true);
    const model = /model IssuedDocumentClearance \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/@@unique\(\[documentId, kind\]\)/);
    expect(model).toMatch(/@@map\("issued_document_clearances"\)/);
    expect(model).not.toMatch(/@relation/);
  });
});
