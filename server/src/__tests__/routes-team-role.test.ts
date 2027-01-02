import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { createTeamAccessGate } from '../identity/team-access.js';
import type { SeedMember, TeamMembership } from '../identity/team-client.js';
import { createLocalMembershipStore, createTeamMembershipChecker, FRESH_SECONDS } from '../identity/team-membership.js';
import { createTeamRoster } from '../identity/team-roster.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ADMIN, accountantHarness, businessOf, json, person, read, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1893 (ADR-837): a business's owner gives somebody on its Barmajiyat team an MTB3A role. The team says who is on
 * it; the role is set here alone, and ends when the person leaves the team.
 */
type Row = Pick<SeedMember, 'id' | 'status'> & { rejoined?: { at: string } };

async function setup(options: { plan?: boolean; off?: boolean } = {}) {
  let store: LedgerStore | null = null;
  let clock = () => new Date(0);
  let firmId = '';
  const team = new Map<string, Row>();
  const down = { value: false };
  const names = new Map<string, string>();
  const answer = <T>(value: () => T): Promise<T> => (down.value ? Promise.reject(new Error('team service down')) : Promise.resolve(value()));
  const client = {
    state: (orgId: string) => answer(() => (orgId === firmId ? { ownerId: 'uid-rana', source: 'TEAM' as const, members: [...team.values()].map((r) => ({ id: r.id, role: 'MEMBER' as const, status: r.status })) } : null)),
    memberOf: (orgId: string, id: string) =>
      answer((): TeamMembership | null => {
        const row = orgId === firmId ? team.get(id) : undefined;
        return row ? { id, role: 'MEMBER', status: row.status, isOwner: false, source: 'TEAM', cacheTtlSeconds: 60, outageGraceSeconds: 600, rejoined: row.rejoined ?? null } : null;
      }),
    namesOf: async (_acting: string, uids: readonly string[]) => new Map(uids.flatMap((u) => (names.has(u) ? [[u, names.get(u)!] as const] : []))),
  };
  const teams = { listTeamSourced: () => store!.businessTeams.listTeamSourced() };
  const identities = { findByUid: (uid: string) => store!.barmajiyatIdentities.findByUid(uid), findByUser: (id: string) => store!.barmajiyatIdentities.findByUser(id) };
  const checker = createTeamMembershipChecker({ client, store: createLocalMembershipStore(() => clock().getTime()), pepper: 'p'.repeat(32), now: () => clock().getTime() });
  const deps: Partial<AppDependencies> = {
    // The free Starter is a plan only where it is switched on; without it a business with no plan has no seat limit.
    ...(options.plan === false ? { store: new MemoryLedgerStore({ starterPlan: true }) } : {}),
    teamAccess: createTeamAccessGate({ teams, identities, checker, now: () => clock().getTime() }),
    ...(options.off ? {} : { teamRoster: createTeamRoster({ client, teams, identities, users: { getById: (id) => store!.users.getById(id) }, checker, logger: { warn: () => undefined } }) }),
  };
  const h = accountantHarness(deps);
  store = h.store;
  clock = h.now;
  const rana = await person(h, { displayName: 'Rana Saleh' });
  firmId = await businessOf(h, rana, 'Saleh & Co');
  expect((await h.app.request(`/admin/v1/organizations/${firmId}`, json({ firmEnabled: true }, ADMIN, 'PATCH'))).status).toBe(200);
  if (options.plan !== false) expect((await h.app.request('/admin/v1/billing/grants', json({ userId: rana.userId, tier: 'FIRM', reason: 'MUT-1893 test' }, ADMIN))).status).toBe(201);
  const link = (p: Person, uid: string) => h.store.barmajiyatIdentities.link({ uid, userId: p.userId, proof: 'EMAIL', at: h.now(), audit: [] });
  await link(rana, 'uid-rana');
  team.set('uid-rana', { id: 'uid-rana', status: 'ACTIVE' });
  await h.store.businessTeams.record({ organizationId: firmId, source: 'TEAM', mirroredMemberIds: [], at: h.now() });
  const later = (seconds: number) => h.setNow(new Date(h.now().getTime() + seconds * 1000));
  later(FRESH_SECONDS);
  /** Somebody with an MTB3A account, on the team. */
  const onTeam = async (displayName: string, uid: string, status: Row['status'] = 'ACTIVE') => {
    const p = await person(h, { displayName });
    await link(p, uid);
    team.set(uid, { id: uid, status });
    return p;
  };
  const list = async (by: Person = rana, query = '?include=team') => (await read(await h.app.request(`/v1/members${query}`, { headers: by.on(firmId) }))).items as Loose[];
  const give = (userId: string, role = 'BOOKKEEPER', by: Person = rana) => h.app.request('/v1/members', json({ userId, role }, by.on(firmId)));
  const expenses = (p: Person) => h.app.request('/v1/expenses', { headers: p.on(firmId) });
  return { h, rana, firmId, team, names, down, later, onTeam, list, give, expenses };
}

const errorOf = async (res: Response) => (await read(res)).error as { code: string; details: Loose };

describe('who is on the team with no role here', () => {
  it('is listed for the owner, by name, and only when asked for', async () => {
    const s = await setup();
    const nour = await s.onTeam('Nour Aziz', 'uid-nour');
    await s.onTeam('Gone Person', 'uid-gone', 'REMOVED');
    s.team.set('uid-tala', { id: 'uid-tala', status: 'ACTIVE' });
    s.names.set('uid-tala', 'Tala Said');
    const items = await s.list();
    expect(items.map((i) => i.name)).toEqual(['Rana Saleh', 'Nour Aziz', 'Tala Said']);
    expect(items[1]).toMatchObject({ role: null, onTeam: true, pending: false, userId: nour.userId });
    expect(items[2]).toMatchObject({ role: null, onTeam: true, pending: true, userId: null });
    expect((await s.list(s.rana, '')).map((i) => i.name)).toEqual(['Rana Saleh']);
  });

  it('is not listed for a bookkeeper, nor while the Team service doesn’t answer', async () => {
    const s = await setup();
    const nour = await s.onTeam('Nour Aziz', 'uid-nour');
    await s.onTeam('Sami Khoury', 'uid-sami');
    expect((await s.give(nour.userId)).status).toBe(201);
    expect((await s.list(nour)).map((i) => i.name)).toEqual(['Nour Aziz', 'Rana Saleh']);
    s.down.value = true;
    expect((await s.list()).map((i) => i.name)).toEqual(['Nour Aziz', 'Rana Saleh']);
  });
});

describe('two rows of one person', () => {
  it('their Barmajiyat row decides, and a nameless person is left out', async () => {
    const s = await setup();
    const nour = await s.onTeam('Nour Aziz', 'uid-nour', 'REMOVED');
    s.team.set(nour.userId, { id: nour.userId, status: 'ACTIVE' });
    s.team.set('uid-unknown', { id: 'uid-unknown', status: 'ACTIVE' });
    expect((await s.list()).map((i) => i.name)).toEqual(['Rana Saleh']);
  });
});

describe('giving the role', () => {
  it('opens the business with that role at once, audits it, and removal from the team ends it within a minute', async () => {
    const s = await setup();
    const nour = await s.onTeam('Nour Aziz', 'uid-nour');
    expect((await s.expenses(nour)).status).toBe(404);
    const res = await s.give(nour.userId, 'BOOKKEEPER');
    expect(res.status).toBe(201);
    expect(await read(res)).toEqual({ userId: nour.userId, role: 'BOOKKEEPER' });
    expect((await s.expenses(nour)).status).toBe(200);
    expect((await s.h.store.audit.listByOrganization(s.firmId, 200)).find((e) => e.action === 'membership.granted' && e.entityId === nour.userId)).toMatchObject({ actorId: s.rana.userId, metadata: { role: 'BOOKKEEPER', via: 'team' } });
    expect(await errorOf(await s.give(nour.userId, 'OWNER'))).toMatchObject({ code: 'CONFLICT', details: { reason: 'ALREADY_MEMBER' } });

    s.team.set('uid-nour', { id: 'uid-nour', status: 'REMOVED' });
    s.later(FRESH_SECONDS);
    expect((await s.expenses(nour)).status).toBe(404);
    // Still listed with the seat they hold, so the owner can remove them.
    expect((await s.list()).find((i) => i.name === 'Nour Aziz')).toMatchObject({ role: 'BOOKKEEPER', userId: nour.userId });
  });

  it('answers the same 404 for somebody not on the team, with an account or not', async () => {
    const s = await setup();
    const stranger = await person(s.h, { displayName: 'Stranger' });
    const removed = await s.onTeam('Gone Person', 'uid-gone', 'REMOVED');
    const answers = await Promise.all([stranger.userId, removed.userId, '99999999-9999-4999-8999-999999999999'].map(async (id) => {
      const res = await s.give(id);
      return [res.status, (await errorOf(res)).code];
    }));
    expect(answers).toEqual([[404, 'NOT_FOUND'], [404, 'NOT_FOUND'], [404, 'NOT_FOUND']]);
  });

  it('is the owner’s alone, and changes nothing while the team can’t be read or the list is off', async () => {
    const s = await setup();
    const nour = await s.onTeam('Nour Aziz', 'uid-nour');
    const sami = await s.onTeam('Sami Khoury', 'uid-sami');
    expect((await s.give(nour.userId)).status).toBe(201);
    expect(await errorOf(await s.give(sami.userId, 'OWNER', nour))).toMatchObject({ code: 'ROLE_NOT_PERMITTED' });
    s.down.value = true;
    expect((await s.give(sami.userId)).status).toBe(503);
    expect(await s.h.store.memberships.find(sami.userId, s.firmId)).toBeNull();

    const off = await setup({ off: true });
    const lina = await off.onTeam('Lina Nasser', 'uid-lina');
    expect((await off.give(lina.userId)).status).toBe(404);
  });

  it('takes a seat as an invitation does: the free plan has none for staff', async () => {
    const s = await setup({ plan: false });
    const nour = await s.onTeam('Nour Aziz', 'uid-nour');
    expect(await errorOf(await s.give(nour.userId, 'SUBMITTER'))).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'members' } });
    expect(await s.h.store.memberships.find(nour.userId, s.firmId)).toBeNull();
  });

  it('somebody removed and added to the team again reads as without a role, and gets only the new one', async () => {
    const s = await setup();
    const nour = await s.onTeam('Nour Aziz', 'uid-nour');
    expect((await s.give(nour.userId, 'OWNER')).status).toBe(201);
    s.later(3600);
    s.team.set('uid-nour', { id: 'uid-nour', status: 'ACTIVE', rejoined: { at: s.h.now().toISOString() } });
    s.later(FRESH_SECONDS);
    expect((await s.list()).find((i) => i.name === 'Nour Aziz')).toMatchObject({ role: null, onTeam: true });
    expect((await s.give(nour.userId, 'SUBMITTER')).status).toBe(201);
    expect(await s.h.store.memberships.find(nour.userId, s.firmId)).toMatchObject({ role: 'SUBMITTER' });
  });
});
