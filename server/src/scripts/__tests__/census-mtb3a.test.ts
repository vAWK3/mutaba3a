import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertOutsideRepo, assertReadOnly, guarded, normaliseEmail, type Reader } from '../census/core.js';
import { collectMtb3a, QUERIES } from '../census/mtb3a.js';

const SCHEMA = readFileSync(join(__dirname, '../../../prisma/schema.prisma'), 'utf8');

/** table -> column set, from schema.prisma (@@map / @map aware). */
function schemaColumns(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of SCHEMA.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const body = m[2] ?? '';
    const table = body.match(/@@map\("([^"]+)"\)/)?.[1] ?? m[1] ?? '';
    const cols = new Set<string>();
    for (const line of body.split('\n')) {
      const field = line.match(/^\s{2}(\w+)\s+[A-Za-z]/);
      if (!field || line.trim().startsWith('@@') || line.trim().startsWith('//')) continue;
      cols.add(line.match(/@map\("([^"]+)"\)/)?.[1] ?? field[1] ?? '');
    }
    out.set(table, cols);
  }
  return out;
}

describe('census guards', () => {
  it('should accept one SELECT and refuse every write, DDL and multi-statement query', () => {
    for (const sql of Object.values(QUERIES)) expect(() => assertReadOnly(sql)).not.toThrow();
    for (const sql of ['UPDATE "users" SET "email" = 1', 'DELETE FROM "users"', 'INSERT INTO "users" VALUES (1)', 'DROP TABLE "users"', 'SELECT 1; DELETE FROM "users"', 'SET TRANSACTION READ WRITE', 'WITH x AS (DELETE FROM "users" RETURNING 1) SELECT * FROM x']) {
      expect(() => assertReadOnly(sql), sql).toThrow();
    }
  });

  it('should not trip on a quoted column holding a keyword', () => {
    expect(() => assertReadOnly('SELECT u."updatedAt", u."createdAt" FROM "users" u')).not.toThrow();
  });

  it('should refuse an output folder inside a git working tree and accept one outside', () => {
    expect(() => assertOutsideRepo(join(__dirname, 'out'))).toThrow(/git working tree/);
    expect(() => assertOutsideRepo(mkdtempSync(join(tmpdir(), 'census-')))).not.toThrow();
  });

  it('should normalise emails the way MTB3A stores them', () => {
    expect(normaliseEmail('  Sader@Basel.PS ')).toBe('sader@basel.ps');
  });
});

describe('census SQL against schema.prisma', () => {
  it('should only name tables and columns that exist', () => {
    const schema = schemaColumns();
    for (const [name, sql] of Object.entries(QUERIES)) {
      const aliases = new Map([...sql.matchAll(/(?:FROM|JOIN)\s+"(\w+)"\s+(\w+)/g)].map((t) => [t[2] ?? '', t[1] ?? ''] as const));
      expect(aliases.size, name).toBeGreaterThan(0);
      for (const [, table] of aliases) expect(schema.has(table), `${name}: table ${table}`).toBe(true);
      for (const ref of sql.matchAll(/\b(\w)\."(\w+)"/g)) {
        const table = aliases.get(ref[1] ?? '');
        expect(table, `${name}: alias ${ref[1]}`).toBeDefined();
        expect(schema.get(table as string)?.has(ref[2] ?? ''), `${name}: ${table}.${ref[2]}`).toBe(true);
      }
    }
  });
});

describe('collectMtb3a', () => {
  const answers: Record<string, Array<Record<string, unknown>>> = {
    [QUERIES.people]: [
      { id: 'u1', email: ' Sader@Basel.PS ', status: 'ACTIVE', emailVerified: true, hasPassword: true, passwordChosen: true, signedUpVia: null, isOperator: false, lastSignInAt: new Date('2026-12-01T00:00:00Z'), passkeys: BigInt(1), twoFactor: 'totp' },
    ],
    [QUERIES.orgs]: [{ id: 'o1', profileType: 'BUSINESS', ownerUserId: 'u1', personalOwnerUserId: null, memberSynced: false, firmEnabled: true }],
    [QUERIES.memberships]: [{ userId: 'u1', organizationId: 'o1', role: 'OWNER' }],
    [QUERIES.invitations]: [{ organizationId: 'o1', email: 'New@x.com', role: 'SUBMITTER', expiresAt: new Date('2026-12-30T00:00:00Z') }],
    [QUERIES.seats]: [{ tenantId: 'sader', organizationId: null, email: 'Basel@Sader-Law.com', malafatRole: 'PARTNER', userId: null, linkedAt: null, removedAt: null }],
  };

  it('should run the five SELECTs and shape the rows', async () => {
    const seen: string[] = [];
    const reader: Reader = { rows: async (sql) => { seen.push(sql); return answers[sql] ?? []; } };
    const census = await collectMtb3a(reader, new Date('2026-12-19T00:00:00Z'));
    expect(seen.sort()).toEqual(Object.values(QUERIES).sort());
    expect(census.people[0]).toMatchObject({ email: 'sader@basel.ps', passkeys: 1, twoFactor: 'totp', emailVerified: true, lastSignInAt: '2026-12-01T00:00:00.000Z' });
    expect(census.invitations[0]?.email).toBe('new@x.com');
    expect(census.seats[0]).toMatchObject({ email: 'basel@sader-law.com', userId: null, organizationId: null });
  });

  it('should return empty lists for an empty database', async () => {
    const census = await collectMtb3a({ rows: async () => [] }, new Date());
    expect(census).toMatchObject({ people: [], orgs: [], memberships: [], invitations: [], seats: [] });
  });

  it('should never reach the database with a non-SELECT', async () => {
    await expect(guarded({ rows: async () => [] }).rows('DELETE FROM "users"')).rejects.toThrow(/only SELECT/);
  });
});
