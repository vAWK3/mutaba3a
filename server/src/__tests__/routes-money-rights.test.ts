import { describe, expect, it, vi } from 'vitest';
import type * as Reviewers from '../reviewers.js';
import type { GivenMoneyRight } from '../repositories/ports.js';
import type { TeamRoster, TeamStanding } from '../identity/team-roster.js';
import { connectDelegated, lawyer, malafatFirm, type DelegatedHarness } from './helpers/delegated.js';
import { matrixWorld, OPERATIONS, type MatrixWorld } from './helpers/malafat-matrix.js';
import { json, read, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-2856 (ADR-841): See, Record and Manage on a Malafat firm's money. A Partner gives one through Malafat; the firm's
 * key only ever lowers one; MTB3A reads its own row on every call.
 */
/** The in-memory store makes its own ids: a test names one of them the reviewers' business (as reviewers-business.test.ts does). */
const stand = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('../reviewers.js', async (original) => {
  const real = await original<typeof Reviewers>();
  return { ...real, isReviewers: (id: string | null | undefined) => real.isReviewers(id) || (stand.id !== null && id === stand.id) };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies, as in the other route tests
type Body = any;

async function world(options: { off?: boolean; mirror?: boolean } = {}) {
  const uids = new Map<string, string>();
  const standings = new Map<string, TeamStanding>();
  const rejoined = new Set<string>();
  /** Whose team somebody is on; somebody not named here is on whichever is asked about. */
  const teamOf = new Map<string, string>();
  const roster: TeamRoster = {
    people: async () => null,
    standing: async (org, userId) => ((teamOf.get(userId) ?? org) === org ? (standings.get(userId) ?? 'not_on_team') : 'not_on_team'),
    rejoinedAfter: async (_org, userId) => rejoined.has(userId),
    userIdOf: async (uid) => uids.get(uid) ?? null,
    standingOfUid: async (_org, uid) => standings.get(uid) ?? 'not_on_team',
    forget: async () => undefined,
  };
  const w = await matrixWorld({ door: 'malafat', role: 'Submitter', on: true, app: { malafatMoneyRights: !options.off, teamRoster: roster } });
  await w.h.store.businessTeams.record({ organizationId: w.firm.organizationId, source: options.mirror ? 'MIRROR' : 'TEAM', mirroredMemberIds: [], at: w.h.now() });
  const known = (p: Person, uid: string) => {
    uids.set(uid, p.userId);
    standings.set(p.userId, 'active');
  };
  known(w.person, 'uid-person');
  known(w.partner, 'uid-partner');
  const partner = (await connectDelegated(w.h, w.partner, w.firm)).headers();
  const give = (right: GivenMoneyRight, uid = 'uid-person', headers: Record<string, string> = partner) => w.h.app.request(`/v1/members/money-rights/${uid}`, json({ right }, headers, 'PUT'));
  const lower = (right: GivenMoneyRight, uid = 'uid-person', key = w.key) => w.h.app.request(`/v1/integration/members/${uid}/money-right`, json({ right }, key, 'PUT'));
  const held = async (headers = w.as) => (await read(await w.h.app.request('/v1/me', { headers }))).profiles[0].moneyRight as string | undefined;
  return { w, partner, give, lower, held, standings, uids, rejoined, teamOf };
}

const errorOf = async (res: Response) => ({ status: res.status, ...(await read(res)).error }) as Body;
const run = (w: MatrixWorld, name: string) => OPERATIONS[name]!(w);

describe('giving and taking a right', () => {
  it('is in force from the next request, and recorded with the Partner who gave it', async () => {
    const { w, give, held } = await world();
    expect(await held()).toBe('NONE');
    const res = await give('MANAGE');
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toEqual({ uid: 'uid-person', right: 'MANAGE' });
    expect(await held()).toBe('MANAGE');
    expect((await give('SEE')).status).toBe(200);
    expect(await held()).toBe('SEE');
    const rows = (await w.h.store.audit.listByOrganization(w.firm.organizationId, 200)).filter((e) => e.action === 'member.money_right_changed');
    expect(rows.map((r) => [r.metadata?.from, r.metadata?.to]).sort()).toEqual([['MANAGE', 'SEE'], ['NONE', 'MANAGE']]);
    for (const r of rows) expect(r).toMatchObject({ actorType: 'USER', actorId: w.partner.userId, entityId: w.person.userId });
  });

  it('is an owner’s alone, never for themselves or another owner', async () => {
    const { w, give, held, uids } = await world();
    expect(await errorOf(await give('MANAGE', 'uid-partner'))).toMatchObject({ status: 403, details: { reason: 'SELF' } });
    const second = await lawyer(w.h, w.firm, 'PARTNER');
    uids.set('uid-second', second.userId);
    expect(await errorOf(await give('NONE', 'uid-second'))).toMatchObject({ status: 409, details: { reason: 'OWNER' } });
    // `lawyer` sends the firm's whole list again, which decides every role: so before the right is given.
    const third = await lawyer(w.h, w.firm, 'INTERN');
    uids.set('uid-third', third.userId);
    expect((await give('MANAGE')).status).toBe(200);
    // Somebody who manages the money gives nobody a right, themselves included.
    expect(await errorOf(await give('SEE', 'uid-third', w.as))).toMatchObject({ status: 403, code: 'ROLE_NOT_PERMITTED' });
    expect(await held()).toBe('MANAGE');
  });

  it('asks the team for more and never for less', async () => {
    const { w, give, held, standings } = await world();
    standings.set(w.person.userId, 'not_on_team');
    expect((await give('SEE')).status).toBe(404);
    standings.set(w.person.userId, 'unavailable');
    expect((await give('SEE')).status).toBe(503);
    expect(await held()).toBe('NONE');
    standings.set(w.person.userId, 'active');
    expect((await give('RECORD')).status).toBe(200);
    standings.set(w.person.userId, 'unavailable');
    expect((await give('NONE')).status).toBe(200);
    expect(await held()).toBe('NONE');
  });

  it('tells a stranger from somebody on the team with no MTB3A account', async () => {
    const { give, standings } = await world();
    expect((await give('SEE', 'uid-stranger')).status).toBe(404);
    standings.set('uid-new', 'active');
    expect(await errorOf(await give('SEE', 'uid-new'))).toMatchObject({ status: 409, details: { reason: 'NO_ACCOUNT' } });
    expect((await give('NONE', 'uid-new')).status).toBe(200);
  });

  it('MUT-2882: taking from somebody off the team answers the same with and without an MTB3A account', async () => {
    const { w, give, uids } = await world();
    uids.set('uid-outside', (await lawyer(w.h, await malafatFirm(w.h as DelegatedHarness), 'INTERN')).userId);
    const answers = await Promise.all(['uid-outside', 'uid-stranger'].map(async (uid) => { const e = await errorOf(await give('NONE', uid)); return [e.status, e.code]; }));
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]![0]).toBe(404);
  });

  it('is not there while the switch is off, nor on a firm the Team service doesn’t keep', async () => {
    const off = await world({ off: true });
    expect((await off.give('SEE')).status).toBe(404);
    expect((await off.lower('NONE')).status).toBe(404);
    expect(await off.held()).toBeUndefined();
    const mirror = await world({ mirror: true });
    expect(await errorOf(await mirror.give('SEE'))).toMatchObject({ status: 409, details: { reason: 'RIGHTS_NOT_GIVEN_HERE' } });
    expect(await mirror.held()).toBeUndefined();
  });
});

describe('the firm’s key', () => {
  it('lowers a right and never raises one, nor touches an owner', async () => {
    const { w, give, lower, held, uids } = await world();
    expect(await errorOf(await lower('SEE'))).toMatchObject({ status: 409, details: { reason: 'RAISE_REFUSED' } });
    expect((await give('MANAGE')).status).toBe(200);
    expect((await lower('RECORD')).status).toBe(200);
    expect(await held()).toBe('RECORD');
    expect(await errorOf(await lower('MANAGE'))).toMatchObject({ status: 409, details: { reason: 'RAISE_REFUSED' } });
    expect(await errorOf(await lower('NONE', 'uid-partner'))).toMatchObject({ status: 409, details: { reason: 'OWNER' } });
    uids.set('uid-outside', (await lawyer(w.h, await malafatFirm(w.h as DelegatedHarness), 'INTERN')).userId);
    expect((await lower('NONE', 'uid-outside')).status).toBe(404);
  });

  it('no longer sends the firm’s roles, and the Partner’s door is not the key’s', async () => {
    const { w } = await world();
    const sync = await w.h.app.request('/v1/integration/members', json({ members: w.firm.seats }, { ...w.key, 'idempotency-key': 'sync-mut-2856' }, 'PUT'));
    expect(await errorOf(sync)).toMatchObject({ status: 409, details: { reason: 'RIGHTS_GIVEN_BY_OWNERS' } });
    expect((await w.h.app.request('/v1/members/money-rights/uid-person', json({ right: 'MANAGE' }, w.key, 'PUT'))).status).toBe(403);
  });
});

describe('owning the business through Malafat (MUT-2863)', () => {
  const connect = (w: MatrixWorld, userId: string, uid: string) => w.h.store.barmajiyatIdentities.link({ uid, userId, proof: 'PASSWORD', at: w.h.now(), audit: [] });
  const rowOf = (w: MatrixWorld, userId: string) => w.h.store.memberships.find(userId, w.firm.organizationId);
  /** A second Partner made one here, beside the first. */
  async function withNewPartner() {
    const all = await world();
    await connect(all.w, all.w.person.userId, 'uid-person');
    expect((await all.give('OWNER')).status).toBe(200);
    return all;
  }

  it('a Partner makes a new one an owner, and the history says who', async () => {
    const { w, held, give } = await withNewPartner();
    expect(await held()).toBe('OWNER');
    expect(await rowOf(w, w.person.userId)).toMatchObject({ role: 'OWNER', moneyRightByUserId: w.partner.userId, ownerThroughMalafatAt: expect.any(Date) });
    expect((await give('OWNER')).status).toBe(200);
    const rows = (await w.h.store.audit.listByOrganization(w.firm.organizationId, 200)).filter((e) => e.action === 'member.money_right_changed');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorType: 'USER', actorId: w.partner.userId, entityId: w.person.userId, metadata: { from: 'NONE', to: 'OWNER' } });
  });

  it('needs the person’s own connected account and a place on the team', async () => {
    const { w, give, held, standings } = await world();
    expect(await errorOf(await give('OWNER'))).toMatchObject({ status: 409, details: { reason: 'NO_ACCOUNT' } });
    await connect(w, w.person.userId, 'uid-person');
    standings.set(w.person.userId, 'not_on_team');
    expect((await give('OWNER')).status).toBe(404);
    standings.set(w.person.userId, 'unavailable');
    expect((await give('OWNER')).status).toBe(503);
    expect(await held()).toBe('NONE');
  });

  it('is never given by the key, by somebody who is not an owner, or to oneself', async () => {
    const { w, give, lower, held, uids } = await world();
    await connect(w, w.person.userId, 'uid-person');
    expect((await lower('OWNER')).status).toBe(422);
    expect((await give('OWNER', 'uid-person', w.key)).status).toBe(403);
    const third = await lawyer(w.h, w.firm, 'INTERN');
    uids.set('uid-third', third.userId);
    expect((await give('MANAGE')).status).toBe(200);
    expect(await held()).toBe('MANAGE');
    expect(await errorOf(await give('OWNER', 'uid-third', w.as))).toMatchObject({ status: 403, code: 'ROLE_NOT_PERMITTED' });
    expect(await errorOf(await give('OWNER', 'uid-person', w.as))).toMatchObject({ status: 403 });
    expect(await held()).toBe('MANAGE');
  });

  it('is not given by a Partner who just left the team', async () => {
    const { w, give, held, standings, rejoined } = await world();
    await connect(w, w.person.userId, 'uid-person');
    standings.set(w.partner.userId, 'not_on_team');
    expect((await give('OWNER')).status).toBe(403);
    standings.set(w.partner.userId, 'unavailable');
    expect((await give('OWNER')).status).toBe(503);
    standings.set(w.partner.userId, 'active');
    rejoined.add(w.partner.userId);
    expect((await give('OWNER')).status).toBe(403);
    expect(await held()).toBe('NONE');
  });

  it('ends with the firm’s key, and leaves what the new role gives', async () => {
    const { w, give, lower, held } = await withNewPartner();
    expect(await errorOf(await give('NONE'))).toMatchObject({ status: 409, details: { reason: 'OWNER' } });
    expect((await lower('RECORD')).status).toBe(200);
    expect(await held()).toBe('RECORD');
    const row = await rowOf(w, w.person.userId);
    expect(row).toMatchObject({ role: 'BOOKKEEPER', moneyRight: 'RECORD' });
    expect(row?.ownerThroughMalafatAt).toBeUndefined();
    expect(await errorOf(await lower('MANAGE'))).toMatchObject({ status: 409, details: { reason: 'RAISE_REFUSED' } });
  });

  it('never ends for somebody who owns it in their own right, whatever Malafat asks', async () => {
    const { w, give, lower, uids } = await world();
    const second = await lawyer(w.h, w.firm, 'PARTNER');
    uids.set('uid-second', second.userId);
    await connect(w, second.userId, 'uid-second');
    expect((await give('OWNER', 'uid-second')).status).toBe(200);
    expect((await rowOf(w, second.userId))?.ownerThroughMalafatAt).toBeUndefined();
    expect(await errorOf(await lower('NONE', 'uid-second'))).toMatchObject({ status: 409, details: { reason: 'OWNER' } });
  });

  it('never leaves the business without an owner who is on the team', async () => {
    const { w, lower, held, standings, rejoined } = await withNewPartner();
    rejoined.add(w.partner.userId);
    expect(await errorOf(await lower('NONE'))).toMatchObject({ status: 409, details: { reason: 'OWNER' } });
    rejoined.clear();
    standings.set(w.partner.userId, 'not_on_team');
    expect(await errorOf(await lower('NONE'))).toMatchObject({ status: 409, details: { reason: 'OWNER' } });
    standings.set(w.partner.userId, 'unavailable');
    expect((await lower('NONE')).status).toBe(503);
    expect(await held()).toBe('OWNER');
  });

  it('MUT-2863: on the store reviewers’ business (Demo Bakery) ownership is neither given nor ended', async () => {
    const { w, give, lower } = await withNewPartner();
    const fresh = await world();
    await connect(fresh.w, fresh.w.person.userId, 'uid-person');
    try {
      stand.id = fresh.w.firm.organizationId;
      expect(await errorOf(await fresh.give('OWNER'))).toMatchObject({ status: 409, details: { reason: 'RIGHTS_NOT_GIVEN_HERE' } });
      expect((await rowOf(fresh.w, fresh.w.person.userId))?.role).not.toBe('OWNER');
      // An ownership already there is not ended there either.
      stand.id = w.firm.organizationId;
      expect(await errorOf(await give('NONE'))).toMatchObject({ status: 409, details: { reason: 'RIGHTS_NOT_GIVEN_HERE' } });
      expect(await errorOf(await lower('NONE'))).toMatchObject({ status: 409, details: { reason: 'RIGHTS_NOT_GIVEN_HERE' } });
      expect((await rowOf(w, w.person.userId))?.role).toBe('OWNER');
    } finally {
      stand.id = null;
    }
  });

  it('is not there while the switch is off', async () => {
    const { w, give } = await world({ off: true });
    await connect(w, w.person.userId, 'uid-person');
    expect((await give('OWNER')).status).toBe(404);
    expect((await rowOf(w, w.person.userId))?.role).not.toBe('OWNER');
  });
});

describe('another firm (MUT-2880)', () => {
  /** A second Malafat firm with rights on, its key and its Partner. The first firm's people are not on its team. */
  async function twoFirms() {
    const all = await world();
    const { w, teamOf, uids, standings } = all;
    const other = await malafatFirm(w.h);
    await w.h.store.businessTeams.record({ organizationId: other.organizationId, source: 'TEAM', mirroredMemberIds: [], at: w.h.now() });
    for (const p of [w.person, w.partner]) teamOf.set(p.userId, w.firm.organizationId);
    const theirPartner = await lawyer(w.h, other, 'PARTNER');
    uids.set('uid-their-partner', theirPartner.userId);
    standings.set(theirPartner.userId, 'active');
    teamOf.set(theirPartner.userId, other.organizationId);
    await w.h.store.barmajiyatIdentities.link({ uid: 'uid-person', userId: w.person.userId, proof: 'PASSWORD', at: w.h.now(), audit: [] });
    const theirs = (await connectDelegated(w.h, theirPartner, other)).headers();
    const theirKey = { authorization: `Bearer ${other.orgKey}` };
    const ownTeam = () => w.h.store.memberships.listByOrganization(w.firm.organizationId);
    const theirTeam = () => w.h.store.memberships.listByOrganization(other.organizationId);
    // The token works on its own team, so a 404 below is about the person and not about the connection.
    const theirStaff = await lawyer(w.h, other, 'INTERN');
    uids.set('uid-their-staff', theirStaff.userId);
    standings.set(theirStaff.userId, 'active');
    teamOf.set(theirStaff.userId, other.organizationId);
    expect((await all.give('SEE', 'uid-their-staff', theirs)).status).toBe(200);
    return { ...all, other, theirs, theirKey, ownTeam, theirTeam };
  }

  it('its key reads and changes nothing here', async () => {
    const { w, give, lower, theirKey, ownTeam, theirTeam } = await twoFirms();
    expect((await give('MANAGE')).status).toBe(200);
    const before = [await ownTeam(), await theirTeam()];
    for (const uid of ['uid-person', 'uid-partner', 'uid-guessed']) expect((await lower('NONE', uid, theirKey)).status, uid).toBe(404);
    // Naming this firm's profile beside its own key changes nothing either.
    expect((await lower('NONE', 'uid-person', { ...theirKey, 'x-mutaba3a-profile': w.firm.organizationId } as typeof theirKey)).status).toBe(404);
    expect([await ownTeam(), await theirTeam()]).toEqual(before);
  });

  it('its Partner gives and takes nothing here, and gains nobody from here', async () => {
    const { w, give, theirs, ownTeam, theirTeam } = await twoFirms();
    expect((await give('MANAGE')).status).toBe(200);
    const before = [await ownTeam(), await theirTeam()];
    for (const uid of ['uid-person', 'uid-partner']) {
      for (const right of ['NONE', 'MANAGE', 'OWNER'] as const) expect((await give(right, uid, theirs)).status, `${right} for ${uid}`).toBe(404);
    }
    expect((await give('MANAGE', 'uid-guessed', theirs)).status).toBe(404);
    const atOurs = await give('NONE', 'uid-person', { ...theirs, 'x-mutaba3a-profile': w.firm.organizationId });
    expect(atOurs.status).toBe(404);
    expect([await ownTeam(), await theirTeam()]).toEqual(before);
  });
});

describe('what each right opens', () => {
  const MONEY = ['create an agreement', 'create a retainer', 'record income owed', 'credit an owed', 'write off an owed'];

  it('Manage: agreements, retainers and owed amounts, through Malafat', async () => {
    const { w, give } = await world();
    expect((await give('MANAGE')).status).toBe(200);
    for (const name of MONEY) {
      const res = await run(w, name);
      expect(res.status, `${name}: ${await res.clone().text()}`).toBeLessThan(300);
    }
  });

  // On a firm whose money is MTB3A's a Bookkeeper records an Owed (ADR-815, malafat-firm-matrix.test.ts); changing one is an owner's, or Manage's.
  it('Record: exactly a Bookkeeper’s: they record an Owed, and none of the rest', async () => {
    const { w, give } = await world();
    expect((await give('RECORD')).status).toBe(200);
    for (const name of MONEY) expect((await run(w, name)).status, name).toBe(name === 'record income owed' ? 201 : 403);
  });

  it('See: reads the firm’s money and changes nothing', async () => {
    const { w, give } = await world();
    expect((await give('SEE')).status).toBe(200);
    // Owed money and clients are read and added in MTB3A itself: those routes don't take Malafat's token, whoever it acts for.
    for (const path of ['/v1/receivables', '/v1/payments', '/v1/expenses']) expect((await w.get(path, w.session)).status, path).toBe(200);
    expect((await w.get('/v1/expenses')).status).toBe(200);
    for (const name of [...MONEY, 'record income received']) {
      expect(await errorOf(await run(w, name)), name).toMatchObject({ status: 403, details: { reason: 'MONEY_SEE_ONLY' } });
    }
    const owed = await w.owed();
    const received = { kind: 'received', amount: '80.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id };
    for (const [path, body] of [
      ['/v1/customers', { name: 'Levi' }], ['/v1/income', received], ['/v1/income', { ...received, kind: 'owed' }],
      [`/v1/receivables/${owed.id}/settle`, {}], [`/v1/receivables/${owed.id}/credits`, { amount: '50.00', reason: 'Discount' }], [`/v1/receivables/${owed.id}/write-off`, {}],
    ] as const) {
      expect(await errorOf(await w.send(path, body, w.session)), `${path}, in the portal`).toMatchObject({ status: 403, details: { reason: 'MONEY_SEE_ONLY' } });
    }
    expect(await errorOf(await w.expense())).toMatchObject({ status: 403, details: { reason: 'MONEY_SEE_ONLY' } });
  });

  it('Manage here is nothing in another firm', async () => {
    const { w, give } = await world();
    expect((await give('MANAGE')).status).toBe(200);
    const other = await malafatFirm(w.h);
    for (const [door, headers] of [['the portal', w.session], ['Malafat', w.as]] as const) {
      const res = await w.h.app.request('/v1/expenses', { headers: { ...headers, 'x-mutaba3a-profile': other.organizationId } });
      expect(res.status, door).toBe(404);
    }
    expect((await w.get('/v1/receivables', { ...w.session, 'x-mutaba3a-profile': other.organizationId })).status).toBe(404);
  });

  it('stays with the owners: the team, accountants and the month', async () => {
    const { w, give } = await world();
    expect((await give('MANAGE')).status).toBe(200);
    const portal = { ...w.person.cookie, 'x-mutaba3a-profile': w.firm.organizationId };
    expect((await w.h.app.request(`/v1/profiles/${w.firm.organizationId}/accountants`, { headers: portal })).status).not.toBe(200);
    expect((await w.h.app.request('/v1/members', json({ userId: w.person.userId, role: 'OWNER' }, portal))).status).not.toBe(201);
    expect((await w.h.app.request('/v1/issuer', json({ vatId: '123456782', dealerType: 'COMPANY' }, portal, 'PUT'))).status).not.toBe(200);
  });

  it('ends with the switch: Malafat’s list decides again, in both directions', async () => {
    const { w, give } = await world();
    expect((await give('MANAGE')).status).toBe(200);
    // What the sync route does once it no longer refuses.
    await lawyer(w.h, w.firm, 'INTERN');
    const row = await w.h.store.memberships.find(w.person.userId, w.firm.organizationId);
    expect(row?.role).toBe('SUBMITTER');
    expect(row?.moneyRightAt).toBeUndefined();
  });

  it('is kept beside the role, with who gave it', async () => {
    const { w, give } = await world();
    expect((await give('MANAGE')).status).toBe(200);
    const row = await w.h.store.memberships.find(w.person.userId, w.firm.organizationId);
    expect(row).toMatchObject({ role: 'BOOKKEEPER', moneyRight: 'MANAGE', moneyRightByUserId: w.partner.userId });
  });
});

