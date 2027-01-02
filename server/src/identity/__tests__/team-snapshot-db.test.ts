import { randomUUID } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { prismaTeamSnapshotLoader, readTeamSnapshot } from '../team-snapshot-db.js';

/** BAR-78: the reconciler's read goes through the census's SELECT gate and reads only what the plan needs. */
describe('readTeamSnapshot', () => {
  it('reads profiles, memberships with their start, live invitations and Identity links, with SELECTs only', async () => {
    const sent: string[] = [];
    const rows = (sql: string): Array<Record<string, unknown>> => {
      if (sql.includes('FROM "organizations"')) return [{ id: 'b1', profileType: 'BUSINESS', ownerUserId: null, firmOwnerUserId: 'u1', personalOwnerUserId: null, memberSynced: false, firmEnabled: true }];
      if (sql.includes('FROM "memberships"')) return [{ userId: 'u1', organizationId: 'b1', role: 'OWNER', createdAt: new Date('2026-12-01T00:00:00Z') }];
      if (sql.includes('FROM "firm_invitations"')) return [{ organizationId: 'b1', email: ' New@X.ps ', role: 'BOOKKEEPER', expiresAt: new Date('2026-12-30T00:00:00Z') }];
      if (sql.includes('FROM "barmajiyat_identities"')) return [{ userId: 'u1', uid: 'uid-1' }];
      if (sql.includes('FROM "business_teams"')) return [{ organizationId: 'b1', source: 'TEAM', mirroredMemberIds: ['uid-1'] }];
      if (sql.includes('FROM "users"')) return [{ id: 'u1' }, { id: 'u2' }];
      throw new Error(`unexpected ${sql}`);
    };
    const snap = await readTeamSnapshot({ rows: async (sql) => { sent.push(sql); return rows(sql); } });
    expect(sent).toHaveLength(6);
    expect(sent.every((s) => /^select\b/i.test(s.trim()))).toBe(true);
    expect(snap.census.orgs).toEqual([{ organizationId: 'b1', profileType: 'BUSINESS', ownerUserId: null, firmOwnerUserId: 'u1', personalOwnerUserId: null, memberSynced: false, firmEnabled: true }]);
    expect(snap.census.invitations[0]).toMatchObject({ email: 'new@x.ps', expiresAt: '2026-12-30T00:00:00.000Z' });
    expect(snap.teams.get('b1')).toEqual({ source: 'TEAM', mirroredMemberIds: ['uid-1'] });
    expect([...snap.userIds]).toEqual(['u1', 'u2']);
    expect(snap.uids.get('u1')).toBe('uid-1');
    expect(snap.memberSince.get('b1:u1')).toEqual(new Date('2026-12-01T00:00:00Z'));
    // MUT-2722: with TEAM_NAMES off, no name is even read.
    expect(snap.names).toBeUndefined();
    expect(snap.brands).toBeUndefined();
    expect(sent.some((s) => /"name"/.test(s))).toBe(false);
  });

  it('reads the names of businesses only when asked, and never a personal profile’s (MUT-2722)', async () => {
    const sent: string[] = [];
    const snap = await readTeamSnapshot({ rows: async (sql) => { sent.push(sql); return sql.includes('"name"') ? [{ id: 'b1', name: 'Studio' }] : []; } }, { names: true });
    expect(snap.names).toEqual(new Map([['b1', 'Studio']]));
    const [names, ...more] = sent.filter((s) => s.includes('"name"'));
    expect(more).toEqual([]);
    expect(names).toBe(`SELECT "id", "name" FROM "organizations" WHERE "profileType"::text = 'BUSINESS' OR ("profileType" IS NULL AND "personalOwnerUserId" IS NULL)`);
  });

  it('reads each business’s names by language and its current logo, without the file, and no personal profile’s (MUT-2862)', async () => {
    const sent: string[] = [];
    const rows = (sql: string): Array<Record<string, unknown>> => {
      if (sql.includes('"business_brand_locales"')) return [{ organizationId: 'b1', locale: 'en', firmName: 'Zaytoun' }, { organizationId: 'b1', locale: 'ar', firmName: null }];
      if (sql.includes('"issuer_brand_locales"')) return [{ organizationId: 'b1', locale: 'en', firmName: 'Old pack' }, { organizationId: 'b1', locale: 'ar', firmName: 'زيتون' }];
      if (sql.includes('"issuer_logos"')) return [{ organizationId: 'b1', id: 'l1', sha256: 'abc' }];
      return [];
    };
    const snap = await readTeamSnapshot({ rows: async (sql) => { sent.push(sql); return rows(sql); } }, { brand: true });
    // A firm still on its imported pack: the pack names a language the profile doesn't.
    expect(snap.brands).toEqual(new Map([['b1', { names: { en: 'Zaytoun', ar: 'زيتون' }, logo: { id: 'l1', sha256: 'abc' } }]]));
    const read = sent.filter((q) => /brand_locales|issuer_logos/.test(q));
    expect(read).toHaveLength(3);
    for (const q of read) expect(q).toContain(`"personalOwnerUserId" IS NULL`);
    expect(read.join()).not.toContain('"bytes"');
  });

  it('TEAM_NAMES alone reads no language names or logo, and TEAM_BRAND alone no single name (MUT-2862)', async () => {
    const reader = (sent: string[]) => ({ rows: async (sql: string) => { sent.push(sql); return []; } });
    const names: string[] = [], brand: string[] = [];
    expect((await readTeamSnapshot(reader(names), { names: true })).brands).toBeUndefined();
    expect(names.some((q) => /brand_locales|issuer_logos/.test(q))).toBe(false);
    const snap = await readTeamSnapshot(reader(brand), { brand: true });
    // Read and found empty: a business with nothing left is still compared.
    expect(snap.brands).toEqual(new Map());
    expect(snap.names).toBeUndefined();
  });
});

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

/** MUT-2862: the same read against real rows, so the query's own WHERE is what leaves a Personal profile out. */
describe.skipIf(!url)('readTeamSnapshot on Postgres', () => {
  it('MUT-2862: the brand read returns companies and owned firms, and no Personal profile’s name or logo', async () => {
    const db = new PrismaClient({ datasources: { db: { url: url! } } });
    const tag = randomUUID();
    const ids: string[] = [];
    let userIds: string[] = [];
    try {
      const user = async (n: number) => (await db.user.create({ data: { email: `snap-${n}-${tag}@example.test`, displayName: 'Snap', locale: 'en', passwordHash: 'x', passwordChangedAt: new Date(), createdAt: new Date(), updatedAt: new Date() } })).id;
      userIds = [await user(1), await user(2), await user(3)];
      const [owner, second, third] = userIds as [string, string, string];
      const org = async (name: string, data: Partial<Prisma.OrganizationUncheckedCreateInput>) => {
        const { id } = await db.organization.create({ data: { name, slug: `${name}-${tag}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', createdAt: new Date(), ...data } });
        ids.push(id);
        await db.businessBrandLocale.create({ data: { organizationId: id, locale: 'en', firmName: `${name} brand` } });
        const logo = await db.issuerLogo.create({ data: { organizationId: id, contentType: 'image/png', bytes: Buffer.from([1]), sha256: name.padEnd(64, '0') } });
        await db.issuingSetup.create({ data: { organizationId: id, logoId: logo.id } });
        return id;
      };
      const company = await org('company', { ownerUserId: owner, profileType: 'BUSINESS' });
      const firm = await org('firm', {});
      const personal = await org('personal', { personalOwnerUserId: second, ownerUserId: second, profileType: 'PERSONAL' });
      const oldPersonal = await org('old-personal', { personalOwnerUserId: third });

      const { brands } = await prismaTeamSnapshotLoader(url!, { brand: true })();
      expect(brands!.get(company)).toMatchObject({ names: { en: 'company brand' }, logo: { sha256: 'company'.padEnd(64, '0') } });
      expect(brands!.get(firm)).toMatchObject({ names: { en: 'firm brand' }, logo: { sha256: 'firm'.padEnd(64, '0') } });
      expect([brands!.has(personal), brands!.has(oldPersonal)]).toEqual([false, false]);
    } finally {
      await db.issuingSetup.deleteMany({ where: { organizationId: { in: ids } } });
      await db.issuerLogo.deleteMany({ where: { organizationId: { in: ids } } });
      await db.businessBrandLocale.deleteMany({ where: { organizationId: { in: ids } } });
      await db.organization.deleteMany({ where: { id: { in: ids } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
      await db.$disconnect();
    }
  });
});
