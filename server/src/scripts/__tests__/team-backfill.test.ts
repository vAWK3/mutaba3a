import { describe, expect, it } from 'vitest';
import { TeamClient, TeamClientError } from '../../identity/team-client.js';
import type { Mtb3aOrg } from '../census/mtb3a.js';
import { inviteRef, planBackfill, teamRoleOf } from '../team-backfill/plan.js';
import { reconcileAll } from '../team-backfill/reconcile.js';
import { seedAll } from '../team-backfill/seed.js';

const NOW = new Date('2026-12-20T10:00:00Z');
const org = (organizationId: string, profileType: string | null, ownerUserId: string | null = null) => ({ organizationId, profileType, ownerUserId, personalOwnerUserId: null, memberSynced: false, firmEnabled: false });
const m = (userId: string, organizationId: string, role: string) => ({ userId, organizationId, role });

describe('planBackfill', () => {
  const census = {
    orgs: [org('b2', 'BUSINESS', 'u1'), org('b1', 'BUSINESS', 'u1'), org('p1', 'PERSONAL', 'u1'), org('x', null), org('b3', 'BUSINESS', null)],
    memberships: [m('u2', 'b1', 'BOOKKEEPER'), m('u1', 'b1', 'OWNER'), m('u3', 'b1', 'SUBMITTER'), m('u1', 'b2', 'OWNER'), m('u1', 'p1', 'OWNER'), m('u9', 'b3', 'BOOKKEEPER')],
    invitations: [
      { organizationId: 'b1', email: 'new@x.ps', role: 'BOOKKEEPER', expiresAt: '2026-12-25T00:00:00Z' },
      { organizationId: 'b1', email: 'old@x.ps', role: 'BOOKKEEPER', expiresAt: '2026-12-01T00:00:00Z' },
      { organizationId: 'p1', email: 'p@x.ps', role: 'BOOKKEEPER', expiresAt: '2026-12-25T00:00:00Z' },
    ],
  };
  const plan = planBackfill(census, new Map([['u1', 'uid-1']]), NOW);

  it('seeds BUSINESS profiles only, in sorted order, and never a personal profile', () => {
    expect(plan.plans.map((p) => p.orgId)).toEqual(['b1', 'b2']);
  });
  it('maps OWNER to ADMIN, everyone else to MEMBER, and uses the uid once linked', () => {
    const b1 = plan.plans[0]!;
    expect(b1.ownerId).toBe('uid-1');
    expect(b1.members.filter((x) => x.status === 'ACTIVE')).toEqual([
      { id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' },
      { id: 'u2', role: 'MEMBER', status: 'ACTIVE' },
      { id: 'u3', role: 'MEMBER', status: 'ACTIVE' },
    ]);
  });
  it('seeds a live invitation as INVITED under an opaque id, and drops an expired one', () => {
    const invited = plan.plans[0]!.members.filter((x) => x.status === 'INVITED');
    expect(invited).toEqual([{ id: inviteRef('b1', 'new@x.ps'), role: 'MEMBER', status: 'INVITED' }]);
    expect(invited[0]!.id).not.toContain('new@x.ps');
  });
  it('skips and names a business with no owner', () => {
    expect(plan.skipped).toEqual([{ orgId: 'b3', reason: 'NO_OWNER' }]);
  });
  it('skips a business whose named owner has no membership', () => {
    const r = planBackfill({ orgs: [org('b', 'BUSINESS', 'ghost')], memberships: [m('u1', 'b', 'BOOKKEEPER')], invitations: [] }, new Map(), NOW);
    expect(r.skipped).toEqual([{ orgId: 'b', reason: 'OWNER_NOT_A_MEMBER' }]);
  });
  it('MUT-2651: a firm nobody created uses its named owner, not the first partner by id; without one, the first partner', () => {
    const firm = { ...org('f', 'BUSINESS'), firmOwnerUserId: 'u2' };
    const memberships = [m('u1', 'f', 'OWNER'), m('u2', 'f', 'OWNER')];
    const of = (o: Mtb3aOrg) => planBackfill({ orgs: [o], memberships, invitations: [] }, new Map([['u2', 'uid-2']]), NOW).plans[0];
    expect(of(firm)).toMatchObject({ ownerId: 'uid-2', ownerUserId: 'u2' });
    expect(of({ ...firm, firmOwnerUserId: null })).toMatchObject({ ownerId: 'u1' });
    expect(of(org('f', 'BUSINESS'))).toMatchObject({ ownerId: 'u1' });
    expect(of({ ...firm, ownerUserId: 'u1' })).toMatchObject({ ownerId: 'u1' });
  });
  it('BAR-46: a firm nobody created is planned as the database stores it, with no type, once its named owner has linked', () => {
    const firm = { ...org('f', null), firmOwnerUserId: 'u2' };
    const memberships = [m('u1', 'f', 'OWNER'), m('u2', 'f', 'OWNER')];
    const run = (o: Mtb3aOrg, links: Array<[string, string]> = []) => planBackfill({ orgs: [o], memberships, invitations: [] }, new Map(links), NOW);
    expect(run(firm, [['u2', 'uid-2']]).plans).toEqual([{ orgId: 'f', ownerId: 'uid-2', ownerUserId: 'u2', members: [{ id: 'u1', role: 'ADMIN', status: 'ACTIVE' }, { id: 'uid-2', role: 'ADMIN', status: 'ACTIVE' }] }]);
    // Another partner's link is not the owner's.
    expect(run(firm, [['u1', 'uid-1']])).toMatchObject({ plans: [], skipped: [{ orgId: 'f', reason: 'OWNER_NOT_LINKED' }] });
  });
  it('BAR-46: a firm without a named owner and a personal profile are not planned or counted', () => {
    const orgs = [{ ...org('empty', null), firmOwnerUserId: null }, org('older', null), { ...org('me', null), personalOwnerUserId: 'u1', firmOwnerUserId: 'u1' }];
    expect(planBackfill({ orgs, memberships: [m('u1', 'me', 'OWNER')], invitations: [] }, new Map([['u1', 'uid-1']]), NOW)).toMatchObject({ plans: [], skipped: [], counts: { businesses: 0 } });
  });
  it('BAR-46: a business a person created is planned before its owner links, as before', () => {
    expect(planBackfill({ orgs: [org('b', 'BUSINESS', 'u1')], memberships: [m('u1', 'b', 'OWNER')], invitations: [] }, new Map(), NOW).plans).toHaveLength(1);
  });
  it('MUT-2651: a named owner who is only a member is still the team’s ADMIN', () => {
    const plan = planBackfill({ orgs: [{ ...org('f', 'BUSINESS'), firmOwnerUserId: 'u1' }], memberships: [m('u1', 'f', 'BOOKKEEPER')], invitations: [] }, new Map(), NOW);
    expect(plan.plans[0]).toMatchObject({ ownerId: 'u1', members: [{ id: 'u1', role: 'ADMIN', status: 'ACTIVE' }] });
  });
  it('counts', () => {
    expect(plan.counts).toEqual({ businesses: 3, seeded: 2, skipped: 1, members: 4, invited: 1, claimedMembers: 2 });
  });
  it('is deterministic: the same input twice gives the same plan', () => {
    expect(planBackfill(census, new Map([['u1', 'uid-1']]), NOW)).toEqual(plan);
  });
  it('teamRoleOf', () => {
    expect(teamRoleOf('OWNER')).toBe('ADMIN');
    expect(teamRoleOf('SUBMITTER')).toBe('MEMBER');
  });
});

describe('TeamClient', () => {
  const fake = (status: number, body: unknown) => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body: unknown }> = [];
    const fetch = (async (url: URL, init: RequestInit) => {
      calls.push({ url: url.toString(), method: String(init.method), headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof globalThis.fetch;
    return { calls, client: new TeamClient({ baseUrl: 'https://team.example', app: 'mtb3a', secret: 's3cret', fetch }) };
  };
  it('seeds with the service key and the body', async () => {
    const { calls, client } = fake(201, { created: true, changed: true });
    expect(await client.seed('b1', 'uid-1', [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }])).toEqual({ created: true, changed: true });
    expect(calls[0]).toMatchObject({ url: 'https://team.example/v1/orgs/b1/seed', method: 'PUT', headers: { 'x-service-key': 'mtb3a.s3cret' } });
    expect(calls[0]!.body).toEqual({ ownerId: 'uid-1', members: [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }] });
  });
  it('encodes ids in the path', async () => {
    const { calls, client } = fake(200, { changed: false });
    await client.mirrorMember('b 1', 'a/b', 'MEMBER', 'REMOVED');
    expect(calls[0]!.url).toBe('https://team.example/v1/orgs/b%201/members/a%2Fb');
  });
  it('turns an error envelope into a TeamClientError carrying the code', async () => {
    const { client } = fake(409, { error: { code: 'NOT_MIRRORED' } });
    await expect(client.setSource('b1', 'TEAM')).rejects.toMatchObject({ status: 409, code: 'NOT_MIRRORED' });
    await expect(client.setSource('b1', 'TEAM')).rejects.toBeInstanceOf(TeamClientError);
  });
  it('reads the feed with a cursor', async () => {
    const { calls, client } = fake(200, { events: [], next: 7 });
    expect(await client.feed(7, 50)).toEqual({ events: [], next: 7 });
    expect(calls[0]!.url).toBe('https://team.example/v1/feed?after=7&limit=50');
  });
});

describe('TeamClient.state', () => {
  it('returns the team, or null on 404', async () => {
    const ok = new TeamClient({ baseUrl: 'https://t', app: 'mtb3a', secret: 's', fetch: (async () => new Response(JSON.stringify({ ownerId: 'o', source: 'MIRROR', members: [] }), { status: 200 })) as unknown as typeof fetch });
    expect(await ok.state('b')).toEqual({ ownerId: 'o', source: 'MIRROR', members: [] });
    const none = new TeamClient({ baseUrl: 'https://t', app: 'mtb3a', secret: 's', fetch: (async () => new Response(JSON.stringify({ error: { code: 'ORG_NOT_FOUND' } }), { status: 404 })) as unknown as typeof fetch });
    expect(await none.state('b')).toBeNull();
  });
});

/** BAR-75: personal profiles have no team; nothing that reaches the Team service may carry one. */
describe('personal profiles never reach the Team service (BAR-75)', () => {
  const census = {
    orgs: [org('b1', 'BUSINESS', 'u1'), org('p1', 'PERSONAL', 'u1'), org('p2', 'PERSONAL', 'u2')],
    memberships: [m('u1', 'b1', 'OWNER'), m('u1', 'p1', 'OWNER'), m('u3', 'p1', 'BOOKKEEPER'), m('u2', 'p2', 'OWNER')],
    invitations: [{ organizationId: 'p1', email: 'p@x.ps', role: 'BOOKKEEPER', expiresAt: '2026-12-25T00:00:00Z' }],
  };

  it('planBackfill drops a personal profile even when it has members and a live invitation', () => {
    const plan = planBackfill(census, new Map(), NOW);
    expect(plan.plans.map((p) => p.orgId)).toEqual(['b1']);
    expect(plan.counts.businesses).toBe(1);
    expect(JSON.stringify(plan)).not.toMatch(/"(p1|p2)"|p@x\.ps/);
  });

  it('apply and dry run through the reconciler never read, seed or mirror a personal profile', async () => {
    const touched: string[] = [];
    const client = {
      state: async (orgId: string) => { touched.push(orgId); return null; },
      seed: async (orgId: string) => { touched.push(orgId); return { created: true, changed: true }; },
      mirrorMember: async (orgId: string) => { touched.push(orgId); return { changed: true }; },
      rename: async (orgId: string) => { touched.push(orgId); return { created: false }; },
      changeOwner: async (orgId: string, ownerId: string) => { touched.push(orgId); return { ownerId, changed: true }; },
      setNames: async (orgId: string) => { touched.push(orgId); },
      setLogo: async (orgId: string) => { touched.push(orgId); },
      removeLogo: async (orgId: string) => { touched.push(orgId); },
    };
    const plan = planBackfill(census, new Map(), NOW);
    const options = (dryRun: boolean) => ({ dryRun, known: { teams: new Map(), userIds: new Set<string>(), linkedUids: new Set<string>() }, records: { teams: { record: async (i: { organizationId: string }) => { touched.push(i.organizationId); } }, now: () => NOW } });
    await reconcileAll(client, plan.plans, options(false));
    await reconcileAll(client, plan.plans, options(true));
    expect(touched.length).toBeGreaterThan(0);
    expect(touched.filter((id) => id.startsWith('p'))).toEqual([]);
  });
});

/** BAR-131 AC 4: a business that started in another app keeps its team; the run goes on after it. */
describe('seedAll', () => {
  const org = (orgId: string, home: string, source: 'MIRROR' | 'TEAM') => ({ orgId, name: null, ownerId: 'u1', home, source, apps: [home] });
  const plan = (orgId: string) => ({ orgId, ownerId: 'u1', ownerUserId: 'u1', members: [{ id: 'u1', role: 'ADMIN' as const, status: 'ACTIVE' as const }] });
  const run = async (orgs: Record<string, ReturnType<typeof org>>, known: Array<[string, { source: 'MIRROR' | 'TEAM'; mirroredMemberIds: string[] }]> = [], refuse: Record<string, [number, string]> = {}) => {
    const seeded: string[] = [], recorded: Array<{ organizationId: string; mirroredMemberIds: string[] }> = [];
    const client = {
      organization: async (id: string) => orgs[id] ?? null,
      seed: async (id: string) => { const r = refuse[id]; if (r) throw new TeamClientError(...r); seeded.push(id); return { created: !orgs[id], changed: !orgs[id] }; },
    };
    const report = await seedAll(client, ['a', 'b', 'c'].map(plan), { known: new Map(known), teams: { record: async (r) => { recorded.push(r); } }, now: () => NOW });
    return { seeded, recorded, report };
  };
  it('skips a business whose home app is not MTB3A, records nothing for it, and seeds the ones after it', async () => {
    for (const source of ['TEAM', 'MIRROR'] as const) {
      const { seeded, recorded, report } = await run({ b: org('b', 'mthool', source), c: org('c', 'mtb3a', 'MIRROR') });
      expect(seeded, source).toEqual(['a', 'c']);
      expect(recorded.map((r) => r.organizationId), source).toEqual(['a', 'c']);
      expect(report, source).toEqual({ seeded: 2, created: 1, changed: 0, unchanged: 1, skipped: [{ orgId: 'b', reason: 'OTHER_HOME' }] });
    }
  });
  it('skips one of MTB3A’s own whose team runs itself, and one known as TEAM that is not there', async () => {
    const { seeded, recorded, report } = await run({ a: org('a', 'mtb3a', 'TEAM') }, [['b', { source: 'TEAM', mirroredMemberIds: [] }]]);
    expect([seeded, recorded.map((r) => r.organizationId)]).toEqual([['c'], ['c']]);
    expect(report.skipped).toEqual([{ orgId: 'a', reason: 'NOT_MIRROR' }, { orgId: 'b', reason: 'TEAM_MISSING' }]);
  });
  it('goes on after a business the Team service refuses as not MTB3A’s; any other refusal stops the run', async () => {
    // The Team service answers "none" for a business MTB3A isn't connected to, then refuses the seed.
    for (const refusal of [[404, 'ORG_NOT_FOUND'], [409, 'NOT_MIRRORED'], [409, 'EMPLOYEES_HELD_BY_TEAM']] as Array<[number, string]>) {
      const { seeded, recorded, report } = await run({}, [], { a: refusal });
      expect(seeded, refusal[1]).toEqual(['b', 'c']);
      expect(recorded.map((r) => r.organizationId), refusal[1]).toEqual(['b', 'c']);
      expect(report.skipped, refusal[1]).toEqual([{ orgId: 'a', reason: 'REFUSED' }]);
    }
    await expect(run({}, [], { a: [409, 'OWNER_MISMATCH'] })).rejects.toMatchObject({ code: 'OWNER_MISMATCH' });
  });
  it('records before it seeds a business that is there, so a run that stops knows its own rows', async () => {
    const order: string[] = [];
    const client = { organization: async () => org('a', 'mtb3a', 'MIRROR'), seed: async () => { order.push('seed'); return { created: false, changed: true }; } };
    await seedAll(client, [plan('a')], { known: new Map(), teams: { record: async () => { order.push('record'); } }, now: () => NOW });
    expect(order).toEqual(['record', 'seed']);
  });
  it('keeps what was mirrored before in the record', async () => {
    const { recorded } = await run({}, [['a', { source: 'MIRROR', mirroredMemberIds: ['old'] }]]);
    expect(recorded[0]!.mirroredMemberIds).toEqual(['old', 'u1']);
  });
});
