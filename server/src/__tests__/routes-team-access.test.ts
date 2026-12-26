import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createTeamAccessGate, TEAM_SOURCES_FRESH_MS, withTeamAccess } from '../identity/team-access.js';
import type { TeamMembership, TeamMemberStatus, TeamSource } from '../identity/team-client.js';
import { createLocalMembershipStore, createTeamMembershipChecker, FRESH_SECONDS, GRACE_SECONDS } from '../identity/team-membership.js';
import type { AppDependencies } from '../app.js';
import type { LedgerStore } from '../repositories/ports.js';
import { addExpense, connectDelegated, delegatedHarness, lawyer, malafatFirm, type DelegatedHarness } from './helpers/delegated.js';
import { ADMIN, json, read, tool, toolError, type Person } from './helpers/oauth-agent.js';

/** MUT-1893 (access part): the team removed someone from a TEAM business; their next request is refused within a minute. */

const UID = 'identity-uid-1';

/** The real gate and checker over a fake Team service, on the harness's own store and clock. */
async function setup(options: { source?: TeamSource; linked?: boolean } = {}) {
  const rows = new Map<string, TeamMembership>();
  const calls: string[] = [];
  const down = { value: false };
  let store: LedgerStore | null = null;
  let clock = () => 0;
  const checker = createTeamMembershipChecker({
    client: {
      memberOf: async (orgId, uid) => {
        calls.push(`${orgId}:${uid}`);
        if (down.value) throw new Error('team service down');
        return rows.get(`${orgId}:${uid}`) ?? null;
      },
    },
    store: createLocalMembershipStore(() => clock()),
    pepper: 'p'.repeat(32),
    now: () => clock(),
  });
  const gate = createTeamAccessGate({
    teams: { listTeamSourced: () => store!.businessTeams.listTeamSourced() },
    identities: { findByUser: (userId) => store!.barmajiyatIdentities.findByUser(userId) },
    checker,
    now: () => clock(),
  });
  const app: Partial<AppDependencies> = { teamAccess: gate, businessHome: true };
  const h = await delegatedHarness({ app });
  store = h.store;
  clock = () => h.now().getTime();
  const firm = await malafatFirm(h);
  const p = await lawyer(h, firm);
  const org = firm.organizationId;
  if (options.linked !== false) await h.store.barmajiyatIdentities.link({ uid: UID, userId: p.userId, proof: 'EMAIL', at: h.now(), audit: [] });
  await h.store.businessTeams.record({ organizationId: org, source: options.source ?? 'TEAM', mirroredMemberIds: [], at: h.now() });
  const id = options.linked === false ? p.userId : UID;
  const row = (status: TeamMemberStatus | null, at = id) => {
    if (!status) rows.delete(`${org}:${at}`);
    else rows.set(`${org}:${at}`, { id: at, role: 'MEMBER', status, isOwner: false, source: 'TEAM', cacheTtlSeconds: 60, outageGraceSeconds: 600 });
  };
  row('ACTIVE');
  const later = (seconds: number) => h.setNow(new Date(h.now().getTime() + seconds * 1000));
  // What the setup's own requests read of the TEAM list is stale by now.
  later(TEAM_SOURCES_FRESH_MS / 1000);
  const expenses = (headers: Record<string, string>) => h.app.request('/v1/expenses', { headers: { ...headers, 'x-mutaba3a-profile': org } });
  return { h, firm, org, p, rows, row, calls, down, later, expenses, gate };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function deviceBearer(h: DelegatedHarness, p: Person): Promise<Record<string, string>> {
  const { email } = (await h.store.users.getById(p.userId))!;
  const res = await h.app.request('/v1/device-sessions', json({ email, password: p.password, deviceName: 'Phone' }));
  expect(res.status).toBe(201);
  return { authorization: `Bearer ${(await read(res)).token as string}` };
}

const profileIds = async (h: DelegatedHarness, headers: Record<string, string>) => ((await read(await h.app.request('/v1/me', { headers }))).profiles as Array<{ id: string }>).map((x) => x.id);

async function refused(res: Response) {
  expect(res.status).toBe(404);
  expect((await read(res)).error).toMatchObject({ code: 'NOT_FOUND', details: { reason: 'PROFILE_NOT_FOUND' } });
}

/** Removed at the Team service, though MTB3A still holds the membership (Malafat's sync, or a copy not yet written). */
const removedByTeam = (s: Setup) => {
  s.row('REMOVED');
  s.later(FRESH_SECONDS);
};

describe('a person the team removed from a TEAM business', () => {
  it('is refused on a cookie session, a phone session, a delegated token and the connector', async () => {
    const s = await setup();
    await s.h.app.request(`/admin/v1/users/${s.p.userId}/features/agent_access`, { method: 'PUT', headers: ADMIN });
    const device = await deviceBearer(s.h, s.p);
    const conn = await connectDelegated(s.h, s.p, s.firm);
    const bearer = { authorization: `Bearer ${conn.access_token}` };
    for (const headers of [s.p.cookie, device, bearer]) expect((await s.expenses(headers)).status).toBe(200);
    expect((await tool(s.h, bearer, 'list_profiles')).items).toHaveLength(1);

    removedByTeam(s);
    for (const headers of [s.p.cookie, device, bearer]) await refused(await s.expenses(headers));
    expect((await addExpense(s.h, conn.headers())).status).toBe(404);
    expect((await tool(s.h, bearer, 'list_profiles')).items).toEqual([]);
    const add = { destination: { kind: 'profile', profileId: s.org }, amount: '45.90', currency: 'ILS', occurredOn: '2026-10-20', idempotencyKey: randomUUID() };
    expect(await toolError(s.h, bearer, 'add_expense', add)).toContain('NOT_FOUND');
    // MTB3A's own record is not touched: this refuses, it does not remove.
    expect(await s.h.store.memberships.find(s.p.userId, s.org)).not.toBeNull();
  });

  it('loses it within a minute, and keeps every other profile', async () => {
    const s = await setup();
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    s.row('REMOVED');
    s.later(FRESH_SECONDS - 1);
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    s.later(1);
    await refused(await s.expenses(s.p.cookie));
    expect(await profileIds(s.h, s.p.cookie)).toEqual([s.p.personalId]);
    expect((await s.h.app.request('/v1/expenses', { headers: { ...s.p.cookie, 'x-mutaba3a-profile': s.p.personalId } })).status).toBe(200);
  });

  it('is refused on a route that names the profile in its path', async () => {
    const s = await setup();
    const home = () => s.h.app.request(`/v1/profiles/${s.org}/home`, { headers: s.p.cookie });
    expect((await home()).status).toBe(200);
    removedByTeam(s);
    expect((await home()).status).toBe(404);
  });

  it('has access again once the team adds them back', async () => {
    const s = await setup();
    removedByTeam(s);
    await refused(await s.expenses(s.p.cookie));
    s.row('ACTIVE');
    s.later(FRESH_SECONDS);
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
  });

  it.each(['INVITED', null] as const)('a row that is %s does not open the business', async (status) => {
    const s = await setup();
    s.row(status);
    await refused(await s.expenses(s.p.cookie));
  });
});

describe('who the team is asked about', () => {
  it('finds a person who has not linked an Identity account by their MTB3A id', async () => {
    const s = await setup({ linked: false });
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    expect(new Set(s.calls)).toEqual(new Set([`${s.org}:${s.p.userId}`]));
    removedByTeam(s);
    await refused(await s.expenses(s.p.cookie));
  });

  it('a linked person whose row is still under their MTB3A id is found, and is refused when that row is removed', async () => {
    const s = await setup();
    s.row(null);
    s.row('ACTIVE', s.p.userId);
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    s.row('REMOVED', s.p.userId);
    s.later(FRESH_SECONDS);
    await refused(await s.expenses(s.p.cookie));
  });

  it('a removed row under the linked account is final, whatever an old row under the MTB3A id says', async () => {
    const s = await setup();
    s.row('ACTIVE', s.p.userId);
    removedByTeam(s);
    await refused(await s.expenses(s.p.cookie));
  });

  it('an active team row gives nothing to someone with no MTB3A membership', async () => {
    const s = await setup();
    const stranger = await lawyer(s.h, await malafatFirm(s.h));
    s.row('ACTIVE', stranger.userId);
    await refused(await s.expenses(stranger.cookie));
  });
});

describe('MIRROR and LEGACY businesses never reach the Team service (BAR-46 AC4)', () => {
  it('a MIRROR business answers from MTB3A alone, even with the service down', async () => {
    const s = await setup({ source: 'MIRROR' });
    s.row('REMOVED');
    s.down.value = true;
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    expect(await profileIds(s.h, s.p.cookie)).toContain(s.org);
    expect(s.calls).toEqual([]);
  });

  it('a person’s other businesses, with no team record at all, are not asked about', async () => {
    const s = await setup();
    await profileIds(s.h, s.p.cookie);
    expect(s.calls.every((c) => c.startsWith(s.org))).toBe(true);
    expect(s.calls.length).toBeGreaterThan(0);
  });

  it('a business handed back to MIRROR is MTB3A’s again: at the service’s word at once, and without a call once recorded', async () => {
    const s = await setup();
    s.rows.set(`${s.org}:${UID}`, { ...s.rows.get(`${s.org}:${UID}`)!, status: 'REMOVED', source: 'MIRROR' });
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    await s.h.store.businessTeams.record({ organizationId: s.org, source: 'MIRROR', mirroredMemberIds: [], at: s.h.now() });
    s.later(Math.max(FRESH_SECONDS, TEAM_SOURCES_FRESH_MS / 1000));
    s.calls.length = 0;
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    expect(s.calls).toEqual([]);
  });
});

describe('the Team service is down', () => {
  it('serves the last ACTIVE answer for ten minutes, then says it cannot check, and leaves the business off the list', async () => {
    const s = await setup();
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    s.down.value = true;
    s.later(GRACE_SECONDS - 1);
    expect((await s.expenses(s.p.cookie)).status).toBe(200);
    s.later(1);
    const res = await s.expenses(s.p.cookie);
    expect(res.status).toBe(503);
    expect((await read(res)).error.code).toBe('SERVICE_UNAVAILABLE');
    expect(await profileIds(s.h, s.p.cookie)).toEqual([s.p.personalId]);
  });

  it('never serves a removed person from the grace', async () => {
    const s = await setup();
    removedByTeam(s);
    await refused(await s.expenses(s.p.cookie));
    s.down.value = true;
    s.later(FRESH_SECONDS);
    expect((await s.expenses(s.p.cookie)).status).toBe(503);
  });
});

describe('what stays on MTB3A’s own records', () => {
  it('the operator still sees the membership, and nothing outside a request is gated', async () => {
    const s = await setup();
    removedByTeam(s);
    const res = await s.h.app.request(`/admin/v1/users/${s.p.userId}/memberships/${s.org}`, { method: 'DELETE', headers: ADMIN });
    expect(res.status).not.toBe(404);
    const other = await lawyer(s.h, s.firm);
    s.calls.length = 0;
    expect(await withTeamAccess(s.h.store, s.gate).memberships.find(other.userId, s.org)).not.toBeNull();
    expect(s.calls).toEqual([]);
  });
});
