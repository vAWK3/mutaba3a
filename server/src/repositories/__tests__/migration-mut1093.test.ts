import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-1093 (epic MUT-1055): one new table, additive, so a rolling deploy's old revision ignores it. Reads the files, no database. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261203100000_mut1093_fx_daily_rate/migration.sql'), 'utf8');
const body = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1093 migration', () => {
  it('creates fx_daily_rates and touches nothing else', () => {
    expect(body.match(/CREATE TABLE/g)).toHaveLength(1);
    expect(body).toMatch(/CREATE TABLE "fx_daily_rates"/);
    expect(body).toMatch(/"rate" DECIMAL\(18,8\) NOT NULL/);
    expect(body).toMatch(/PRIMARY KEY \("date","base","quote"\)/);
    expect(body).not.toMatch(/ALTER TABLE|DROP |UPDATE |DELETE /i);
  });

  it('matches the Prisma model', () => {
    const model = /model FxDailyRate \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/@@id\(\[date, base, quote\]\)/);
    expect(model).toMatch(/rate\s+Decimal\s+@db\.Decimal\(18, 8\)/);
    expect(model).toMatch(/@@map\("fx_daily_rates"\)/);
  });
});
