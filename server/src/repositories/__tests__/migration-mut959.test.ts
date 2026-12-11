import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-959 (ADR-512): every owner of a profile with firm features on gets `team_access`, so no team closes when the gate
 * moves to the owner's flag. Data only, idempotent, and nothing but feature grants is written.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261211180000_mut959_team_access_for_firm_owners';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

describe('MUT-959 migration (team_access for firm owners)', () => {
  it('grants team_access to the owners of firms, never of a personal profile or an operator firm', () => {
    expect(statements).toMatch(/INSERT INTO "user_feature_grants"/);
    expect(statements).toMatch(/'team_access'/);
    expect(statements).toMatch(/"firmEnabledAt" IS NOT NULL/);
    expect(statements).toMatch(/"ownerUserId" IS NOT NULL/);
    expect(statements).toMatch(/"personalOwnerUserId" IS NULL/);
    expect(statements).toMatch(/SELECT DISTINCT "ownerUserId"/);
  });

  it('is idempotent: an open grant is left alone, a revoked one reopens', () => {
    expect(statements).toMatch(/ON CONFLICT \("userId", "feature"\) DO UPDATE SET "revokedAt" = NULL/);
    expect(statements).toMatch(/WHERE "user_feature_grants"\."revokedAt" IS NOT NULL/);
  });

  it('writes nothing else and changes no schema', () => {
    expect(statements).not.toMatch(/DROP |RENAME|DELETE |ALTER TABLE|CREATE TABLE|UPDATE "organizations"/i);
  });

  it('is the last migration on its branch point (after MUT-1711)', () => {
    const dirs = readdirSync(join(SERVER, 'prisma/migrations'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    expect(dirs.indexOf(NAME)).toBeGreaterThan(dirs.indexOf('20261211160100_mut1711_accountant_threads_backfill'));
  });
});
