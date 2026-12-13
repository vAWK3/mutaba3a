import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-667 (ADR-544): additive only, so a rolling deploy's old revision ignores it: one new table and nullable columns on
 * the INSERT-only issuing tables (the immutability triggers are untouched). Reads the files, no database.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261213120000_mut667_foreign_currency/migration.sql'), 'utf8');
const body = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-667 migration', () => {
  it('creates representative_rates and only adds nullable columns', () => {
    expect(body.match(/CREATE TABLE/g)).toHaveLength(1);
    expect(body).toMatch(/CREATE TABLE "representative_rates"/);
    expect(body).toMatch(/PRIMARY KEY \("currency","publishedOn"\)/);
    expect(body).not.toMatch(/DROP |UPDATE |DELETE |TRIGGER|NOT NULL DEFAULT/i);
    const added = [...body.matchAll(/ADD COLUMN\s+"(\w+)" ([A-Z0-9(),]+)(.*?)[,;]?$/gm)];
    expect(added.map((m) => m[1])).toEqual(['baseCurrency', 'fxRate', 'fxRateDate', 'fxRateSource', 'fxRateProposed', 'fxRateProposedSource', 'fxRateProposedDate', 'netBaseMinor', 'vatBaseMinor', 'grossBaseMinor', 'vatTreatment', 'netBaseMinor']);
    for (const m of added) expect(m[3], m[1]).not.toMatch(/NOT NULL/);
  });

  it('matches the Prisma models', () => {
    const model = /model RepresentativeRate \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/@@id\(\[currency, publishedOn\]\)/);
    expect(model).toMatch(/rate\s+Decimal\s+@db\.Decimal\(18, 8\)/);
    const doc = /model IssuedDocument \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    for (const column of ['baseCurrency', 'fxRate', 'fxRateDate', 'fxRateSource', 'fxRateProposed', 'fxRateProposedSource', 'fxRateProposedDate', 'netBaseMinor', 'vatBaseMinor', 'grossBaseMinor', 'vatTreatment']) {
      expect(doc, column).toMatch(new RegExp(`\\n\\s+${column}\\s+\\w+\\?`));
    }
    expect(/model IssuedDocumentLine \{[\s\S]*?\n\}/.exec(schema)?.[0]).toMatch(/netBaseMinor\s+BigInt\?/);
  });
});
