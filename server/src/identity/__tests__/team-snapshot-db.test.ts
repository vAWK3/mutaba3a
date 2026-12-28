import { describe, expect, it } from 'vitest';
import { readTeamSnapshot } from '../team-snapshot-db.js';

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
});
