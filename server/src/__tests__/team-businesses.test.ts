import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAddOwnedTeamBusinesses } from '../identity/team-businesses.js';
import { createCarryTeamDetails } from '../identity/team-details.js';
import { TeamClientError, type TeamOrg, type TeamOrgRow } from '../identity/team-client.js';
import type { Logger } from '../logger.js';
import { identityApp, json, provisionPerson, read, refusal } from './helpers/identity-app.js';

/**
 * BAR-131 (ADR-832): a business that started in another app gets its MTB3A record under the organization's own id, when
 * its owner opens MTB3A or an app's sign-up names it. The Team service decides who the owner is.
 */
const SERVICE = 'mthool-service-token-with-at-least-32-chars';
const UID = 'uid-owner';
const orgOf = (over: Partial<TeamOrg> = {}): TeamOrg => ({ orgId: randomUUID(), name: 'Olive Press', ownerId: UID, source: 'TEAM', home: 'makhzan', apps: ['makhzan', 'mtb3a'], ...over });
const rowOf = (o: TeamOrg, over: Partial<TeamOrgRow> = {}): TeamOrgRow => ({ orgId: o.orgId, name: o.name, role: 'ADMIN', status: 'ACTIVE', source: o.source, isOwner: o.ownerId === UID, ...over });

function setup(orgs: TeamOrg[], rows: TeamOrgRow[] = orgs.map((o) => rowOf(o)), refuse?: TeamClientError, budgetMs?: number) {
  const organization = vi.fn(async (id: string) => orgs.find((o) => o.orgId === id) ?? null);
  const connectSelf = vi.fn(async (id: string, token: string) => {
    expect(token).toBeTruthy();
    if (refuse) throw refuse;
    if (!orgs.some((o) => o.orgId === id)) throw new TeamClientError(404, 'ORG_NOT_FOUND');
    return { apps: ['makhzan', 'mtb3a'], changed: true };
  });
  const orgsOf = vi.fn(async () => rows);
  // MUT-2898: nothing is kept for these in the Team service (team-details.test.ts has those that have).
  const details = { businessDetails: async () => null, businessDetailsImage: async () => null, takeBusinessDetails: async () => true };
  const h = identityApp({
    signup: { open: true },
    app: {
      partnerServiceTokens: { MTHOOL: SERVICE, MALAFAT: SERVICE }, registerBusinessTeam: async () => true, teamOrganizations: { organization, connectSelf, ...details },
    },
  });
  const add = createAddOwnedTeamBusinesses({ store: h.store, client: { organization }, orgsOf, now: h.now, carry: createCarryTeamDetails({ store: h.store, client: details, now: h.now, live: ['IL'], prints: null, logger: { warn: () => {} } as unknown as Logger }), logger: { warn: () => {} } as unknown as Logger, ...(budgetMs === undefined ? {} : { budgetMs }) });
  const headers = (token?: string) => ({ 'x-service-token': SERVICE, ...(token ? { authorization: `Bearer ${token}` } : {}) });
  return {
    ...h, organization, connectSelf, orgsOf,
    make: (body: Record<string, unknown>, token: string | undefined = h.token(UID, { email: 'nour@firm.ps', emailVerified: true }), provider = 'MTHOOL') => h.app.request(`/partner/v1/${provider}/profiles`, json({ externalTenantId: 't-1', displayName: 'Typed in the app', ...body }, headers(token))),
    async owner(uid = UID) {
      const p = await provisionPerson(h);
      await h.store.barmajiyatIdentities.link({ uid, userId: p.id, proof: 'PASSWORD', at: h.now(), audit: [] });
      return p;
    },
    visit: (userId: string) => add(userId, 'req-1'),
    businesses: async (userId: string) => (await h.store.organizations.listOwnedBy(userId)).filter((o) => o.personalOwnerUserId === null),
  };
}

describe('the owner opens MTB3A', () => {
  it('the business is there with the organization’s id, name and owner; opening again changes nothing', async () => {
    const org = orgOf();
    const s = setup([org]);
    const p = await s.owner();
    await s.visit(p.id);
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toMatchObject([{ id: org.orgId, name: 'Olive Press', ownerUserId: p.id, version: 1 }]);
    expect(await s.store.businessTeams.get(org.orgId)).toMatchObject({ source: 'TEAM', mirroredMemberIds: [] });
    expect(s.organization).toHaveBeenCalledTimes(1);
  });

  it('only the owner’s visit makes it: not a member’s, an invited person’s, or someone with no Barmajiyat account', async () => {
    const org = orgOf({ ownerId: 'uid-else' });
    const mine = orgOf();
    const s = setup([org, mine], [rowOf(org), rowOf(mine, { status: 'INVITED' })]);
    const p = await s.owner();
    await s.visit(p.id);
    const unlinked = await provisionPerson(s);
    await s.visit(unlinked.id);
    expect(await s.store.organizations.getByIds([org.orgId, mine.orgId])).toEqual([]);
  });

  it('asks the Team service itself, never only its list: an owner who changed meanwhile makes nothing', async () => {
    const org = orgOf({ ownerId: 'uid-else' });
    const s = setup([org], [rowOf(org, { isOwner: true })]);
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toEqual([]);
  });

  it('a business that started in MTB3A and was erased is not made again, nor asked about on every visit', async () => {
    const org = orgOf({ home: 'mtb3a' });
    const s = setup([org]);
    const p = await s.owner();
    await s.visit(p.id);
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toEqual([]);
    expect(s.organization).toHaveBeenCalledTimes(1);
  });

  it('a record with the id that belongs to someone else is never touched', async () => {
    const org = orgOf();
    const s = setup([org]);
    const other = await provisionPerson(s);
    await s.store.partnerProfiles.addFromTeam({ organizationId: org.orgId, ownerUserId: other.id, name: 'Theirs', slug: 'theirs', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', freeBusinessCap: 1, home: 'makhzan', connection: null, requestId: null, at: s.now() });
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.store.organizations.getById(org.orgId)).toMatchObject({ ownerUserId: other.id, name: 'Theirs' });
    expect(await s.store.memberships.find(p.id, org.orgId)).toBeNull();
  });

  it('a Team service that fails never stops the visit, is not asked again for 15 seconds, and a later visit adds it', async () => {
    const org = orgOf();
    const s = setup([org]);
    const p = await s.owner();
    s.organization.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toEqual([]);
    await s.visit(p.id);
    expect(s.organization).toHaveBeenCalledTimes(1);
    s.advance(0.25);
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toHaveLength(1);
  });

  it('what a former owner’s old list is refused is not refused to the owner', async () => {
    const org = orgOf();
    const s = setup([org], [rowOf(org, { isOwner: true })]);
    const former = await s.owner('uid-former');
    await s.visit(former.id);
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.businesses(former.id)).toEqual([]);
    expect(await s.businesses(p.id)).toHaveLength(1);
  });
});

describe('a business that never connected MTB3A (MUT-2901)', () => {
  it('gets no record; once MTB3A is connected, a visit a minute later makes it under the same id', async () => {
    const org = orgOf({ home: 'malafat', apps: ['malafat'] });
    const s = setup([org]);
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toEqual([]);
    expect(await s.store.organizations.getById(org.orgId)).toBeNull();
    org.apps = ['malafat', 'mtb3a'];
    s.advance(1.1);
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toMatchObject([{ id: org.orgId }]);
  });

  it('as Team answers it: not in the list until MTB3A is connected, then made on the next visit', async () => {
    const org = orgOf({ home: 'malafat', apps: ['malafat'] });
    const rows: TeamOrgRow[] = [];
    const s = setup([org], rows);
    const p = await s.owner();
    await s.visit(p.id);
    org.apps = ['malafat', 'mtb3a'];
    rows.push(rowOf(org));
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toMatchObject([{ id: org.orgId }]);
  });
});

describe('what the visit never does', () => {
  it('writes nothing once its time is over, and the next visit adds it', async () => {
    const org = orgOf();
    const s = setup([org], undefined, undefined, 20);
    const p = await s.owner();
    let answer: (o: TeamOrg) => void = () => {};
    s.organization.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await s.visit(p.id);
    answer(org);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(await s.businesses(p.id)).toEqual([]);
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toHaveLength(1);
  });

  it('gives a business with no name the person’s own: it waits for a name', async () => {
    const s = setup([orgOf({ name: null })]);
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.businesses(p.id)).toEqual([]);
  });
});

describe('POST /partner/v1/{provider}/profiles with organizationId', () => {
  it('MTB3A’s own refusals come before the connection and make nothing', async () => {
    const org = orgOf();
    const s = setup([org]);
    const left = vi.spyOn(s.store.partnerProfiles, 'hasLeftovers').mockResolvedValueOnce(true);
    expect(await refusal(await s.make({ organizationId: org.orgId }), 409)).toMatchObject({ reason: 'ORGANIZATION_UNAVAILABLE' });
    left.mockRestore();
    expect(await refusal(await s.make({ organizationId: org.orgId }, s.token(UID)), 401)).toMatchObject({ reason: 'EMAIL_NOT_VERIFIED' });
    const taken = await provisionPerson(s);
    const { email } = (await s.store.users.getById(taken.id))!;
    expect(await refusal(await s.make({ organizationId: org.orgId }, s.token(UID, { email, emailVerified: true })), 409)).toMatchObject({ reason: 'ACCOUNT_EXISTS' });
    expect(s.connectSelf).not.toHaveBeenCalled();
    expect(await s.store.barmajiyatIdentities.findByUid(UID)).toBeNull();
    expect(await s.store.organizations.getById(org.orgId)).toBeNull();
  });

  it('Malafat gets the same answer whether the owner opened MTB3A first or not', async () => {
    const org = orgOf();
    const s = setup([org]);
    const p = await s.owner();
    expect(await refusal(await s.make({ organizationId: org.orgId }, undefined, 'MALAFAT'), 409)).toMatchObject({ reason: 'OPERATOR_ONLY' });
    await s.visit(p.id);
    expect(await refusal(await s.make({ organizationId: org.orgId }, undefined, 'MALAFAT'), 409)).toMatchObject({ reason: 'OPERATOR_ONLY' });
    expect(s.connectSelf).not.toHaveBeenCalled();
  });

  it('two organizations at once for one tenant: one is made, the other is told so', async () => {
    const [a, b] = [orgOf(), orgOf()];
    const s = setup([a, b]);
    await s.owner();
    const answers = await Promise.all([a, b].map(async (o) => { const res = await s.make({ organizationId: o.orgId }); return { asked: o.orgId, status: res.status, body: await read(res) }; }));
    expect(answers.map((x) => x.status).sort()).toEqual([201, 409]);
    const won = answers.find((x) => x.status === 201)!;
    expect(won.body.profileId).toBe(won.asked);
    expect(answers.find((x) => x.status === 409)!.body.error.details.reason).toBe('TENANT_CONNECTED');
  });

  it.each([['STRONG_FACTOR_REQUIRED', 401, 401, 'STRONG_FACTOR_REQUIRED'], ['UNAUTHENTICATED', 401, 401, 'TOKEN_INVALID'], ['INTERNAL', 500, 503, undefined]] as const)('the Team service’s %s is told as it is, and nothing is made', async (code, status, answer, reason) => {
    const org = orgOf();
    const s = setup([org], [], new TeamClientError(status, code));
    const res = await s.make({ organizationId: org.orgId });
    expect(res.status).toBe(answer);
    expect((await read(res)).error.details?.reason).toBe(reason);
    expect(await s.store.barmajiyatIdentities.findByUid(UID)).toBeNull();
  });

  it('makes the record under that id, named by the Team service, and answers the same twice', async () => {
    const org = orgOf();
    const s = setup([org]);
    const p = await s.owner();
    const token = s.token(UID);
    const res = await s.make({ organizationId: org.orgId }, token);
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ profileId: org.orgId, created: true, owner: 'SET' });
    expect(await s.store.organizations.getById(org.orgId)).toMatchObject({ name: 'Olive Press', ownerUserId: p.id });
    expect(s.connectSelf).toHaveBeenCalledWith(org.orgId, token);
    const again = await s.make({ organizationId: org.orgId });
    expect(again.status).toBe(200);
    expect(await read(again)).toMatchObject({ profileId: org.orgId, created: false, owner: 'SET' });
    expect(await s.businesses(p.id)).toHaveLength(1);
  });

  it('connects the record its owner’s visit made already', async () => {
    const org = orgOf();
    const s = setup([org]);
    const p = await s.owner();
    await s.visit(p.id);
    const res = await s.make({ organizationId: org.orgId });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ profileId: org.orgId, created: false, integration: { externalTenantId: 't-1' } });
  });

  it('refuses, and makes nothing at all: an unknown id, another owner, no person, an old sign-in, an erased MTB3A business', async () => {
    const theirs = orgOf({ ownerId: 'uid-else' });
    const erased = orgOf({ home: 'mtb3a' });
    const s = setup([theirs, erased]);
    expect((await s.make({ organizationId: randomUUID() })).status).toBe(404);
    expect((await s.make({ organizationId: theirs.orgId })).status).toBe(404);
    expect(await refusal(await s.make({ organizationId: erased.orgId }), 409)).toMatchObject({ reason: 'ORGANIZATION_UNAVAILABLE' });
    const nobody = await s.app.request('/partner/v1/MTHOOL/profiles', json({ externalTenantId: 't-1', displayName: 'X', organizationId: erased.orgId }, { 'x-service-token': SERVICE }));
    expect(nobody.status).toBe(422);
    const stale = setup([orgOf()], [], new TeamClientError(401, 'CONFIRM_REQUIRED'));
    expect(await refusal(await stale.make({ organizationId: randomUUID() }), 401)).toMatchObject({ reason: 'TOKEN_STALE' });
    for (const h of [s, stale]) {
      expect(await h.store.organizations.list()).toEqual([]);
      expect(await h.store.barmajiyatIdentities.findByUid(UID)).toBeNull();
    }
  });

  it('another tenant can’t take a connected record, and the id must be the tenant’s own', async () => {
    const org = orgOf();
    const s = setup([org]);
    await s.owner();
    await s.make({ organizationId: org.orgId });
    expect((await s.make({ organizationId: org.orgId, externalTenantId: 't-2' })).status).toBe(409);
    expect((await s.make({ organizationId: randomUUID() })).status).toBe(409);
    expect((await s.make({ organizationId: org.orgId, profileId: org.orgId })).status).toBe(422);
  });

  it('without organizationId nothing changes: MTB3A gives the id and the Team service is not asked', async () => {
    const s = setup([orgOf()]);
    await s.owner();
    expect((await s.make({})).status).toBe(201);
    expect(s.connectSelf).not.toHaveBeenCalled();
  });
});
