import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { visibleVerdictProfilesOf } from '../profile-visibility.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { acceptInvite, accountantHarness, businessOf, expenseOn, idem, inviteAccountant, inviteTokenFor, json, person, read, shared, signupFromInvite, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-2449 (epic MUT-2445, ADR-750): PERSONAL_YOU names which profile is You (the built-in Personal) on /v1/me, and
 * closes it to new accountant access. Off (the default), every answer is what it was.
 */
const pair = () => {
  const store = new MemoryLedgerStore();
  const options = { store, accountantRequests: true, accountantProvisioning: true };
  return { store, off: accountantHarness(options), on: accountantHarness({ ...options, personalYou: true }) };
};
const meText = async (h: AccountantHarness, p: Person) => (await h.app.request('/v1/me', { headers: p.auth })).text();
const typedPersonal = async (h: AccountantHarness, p: Person) => {
  const res = await h.app.request('/v1/profiles', json({ name: 'Home', type: 'PERSONAL', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...p.auth, ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
};
const hide = async (h: AccountantHarness, p: Person) => expect((await h.app.request('/v1/me', json({ personalHidden: true }, p.auth, 'PATCH'))).status).toBe(200);
const refusedAsYou = async (res: Response) => {
  expect(res.status).toBe(409);
  const { error } = await read(res);
  expect(error.code).toBe('CONFLICT');
  expect(error.details).toEqual({ reason: 'PERSONAL_PROFILE' });
};

describe('You on /v1/me (MUT-2449)', () => {
  it('on: names the built-in Personal, and not another profile typed PERSONAL', async () => {
    const { on } = pair();
    const p = await person(on);
    await businessOf(on, p);
    const home = await typedPersonal(on, p);
    const me = JSON.parse(await meText(on, p));
    expect(me.user.features).toContain('personal_you');
    expect(me.you).toEqual({ profileId: p.personalId });
    expect(me.you.profileId).not.toBe(home);
    expect(me.profiles.map((x: Loose) => x.id)).toContain(home);
  });

  it('off: nothing of it shows, and on adds only the feature name and the one field, in the same order', async () => {
    const { on, off } = pair();
    const p = await person(on);
    await businessOf(on, p);
    const before = await meText(off, p);
    expect(before).not.toContain('personal_you');
    const { you, ...rest } = JSON.parse(await meText(on, p));
    expect(you).toBeDefined();
    rest.user.features = rest.user.features.filter((f: string) => f !== 'personal_you');
    expect(JSON.stringify(rest)).toBe(before);
  });

  it('changes no profile: ids, types and records are what they were', async () => {
    const { store, on, off } = pair();
    const p = await person(off);
    await expenseOn(off, p, p.personalId, 'Milk');
    const { orgs, exps } = structuredClone(store.snapshot().maps);
    await meText(on, p);
    expect(store.snapshot().maps.orgs).toEqual(orgs);
    expect(store.snapshot().maps.exps).toEqual(exps);
  });

  it.each(['off', 'on'] as const)('%s: a hidden Personal stays out of the lists, totals and counts of the businesses', async (which) => {
    const h = pair()[which];
    const p = await person(h);
    const business = await businessOf(h, p);
    await expenseOn(h, p, p.personalId, 'Milk');
    await expenseOn(h, p, business, 'Paper');
    await hide(h, p);
    const verdict = await read(await h.app.request('/v1/summaries/verdict?from=2026-11-01&to=2026-11-30', { headers: p.auth }));
    expect(verdict.profiles.map((x: Loose) => x.profileId)).toEqual([business]);
    expect(verdict.total.converted).toBe('-12.00');
    expect((await read(await h.app.request('/v1/entries', { headers: p.auth }))).items).toHaveLength(1);
    const user = (await h.store.users.getById(p.userId))!;
    expect((await visibleVerdictProfilesOf(h.store, user)).map((x) => x.organization.id)).toEqual([business]);
    const me = JSON.parse(await meText(h, p));
    expect(me.user.personalHidden).toBe(true);
    expect(me.you).toEqual(which === 'on' ? { profileId: p.personalId } : undefined);
  });

  it('config: false unless PERSONAL_YOU=true', () => {
    const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db', MUTABA3A_ADMIN_TOKEN: 'x'.repeat(32), API_KEY_ENVIRONMENT: 'test', SESSION_TOKEN_PEPPER: 's'.repeat(32) };
    expect(loadConfig(base).PERSONAL_YOU).toBe(false);
    expect(loadConfig({ ...base, PERSONAL_YOU: 'false' }).PERSONAL_YOU).toBe(false);
    expect(loadConfig({ ...base, PERSONAL_YOU: 'true' }).PERSONAL_YOU).toBe(true);
  });
});

describe('an accountant and You (MUT-2449, ADR-750 d6)', () => {
  it('off: Personal can be shared, as before', async () => {
    const { off } = pair();
    const owner = await person(off);
    expect((await inviteAccountant(off, owner, owner.personalId, 'hadi@books.ps')).status).toBe(201);
  });

  it('on: an invite to You is refused, mails nobody and keeps nothing; a business and another Personal-typed profile are shared as before', async () => {
    const { on } = pair();
    const owner = await person(on);
    await refusedAsYou(await inviteAccountant(on, owner, owner.personalId, 'hadi@books.ps'));
    expect(on.transport.list({ to: 'hadi@books.ps' })).toEqual([]);
    expect(await on.store.accountantGrants.listByOrganization(owner.personalId)).toEqual([]);
    expect((await inviteAccountant(on, owner, await businessOf(on, owner), 'hadi@books.ps')).status).toBe(201);
    expect((await inviteAccountant(on, owner, await typedPersonal(on, owner), 'hadi@books.ps')).status).toBe(201);
  });

  it('on: an invite sent before can no longer be accepted, signed in or by a new account; the invite itself is untouched', async () => {
    const { on, off } = pair();
    const owner = await person(off);
    const accountant = await person(off);
    await inviteAccountant(off, owner, owner.personalId, accountant.email);
    await inviteAccountant(off, owner, owner.personalId, 'new@books.ps');
    await refusedAsYou(await acceptInvite(on, accountant, inviteTokenFor(off, accountant.email)));
    await refusedAsYou(await signupFromInvite(on, inviteTokenFor(off, 'new@books.ps')));
    expect(await on.store.users.findByEmail('new@books.ps')).toBeNull();
    expect((await on.store.accountantGrants.listByOrganization(owner.personalId)).map((g) => g.status)).toEqual(['PENDING', 'PENDING']);
  });

  it('on: the desk’s accept is refused too', async () => {
    const { on, off } = pair();
    const owner = await person(off);
    const accountant = await person(off);
    (on.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people.get(accountant.userId)!.emailVerifiedAt = on.now();
    const { id } = await read(await inviteAccountant(off, owner, owner.personalId, accountant.email));
    await refusedAsYou(await on.app.request(`/v1/clients/invites/${id}/accept`, json({}, accountant.auth)));
    expect(await on.store.accountantGrants.findActive(accountant.userId, owner.personalId)).toBeNull();
  });

  it('on: an accountant’s request can’t be answered with You, and stays open for a business', async () => {
    const { on } = pair();
    const people = (on.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people;
    const accountant = await person(on, { sharing: false });
    const client = await person(on, { sharing: false });
    for (const p of [accountant, client]) people.get(p.userId)!.emailVerifiedAt = on.now();
    await on.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: on.now() });
    const business = await businessOf(on, client);
    const { id } = await read(await on.app.request('/v1/clients/requests', json({ email: client.email }, { ...accountant.auth, ...idem() })));
    const answer = (profileIds: string[]) => on.app.request(`/v1/me/accountant-requests/${id}/accept`, json({ profileIds }, client.auth));
    await refusedAsYou(await answer([business, client.personalId]));
    expect(await on.store.accountantGrants.findActive(accountant.userId, business)).toBeNull();
    expect((await answer([business])).status).toBe(200);
  });

  it('on: access given before keeps working, and can be taken back', async () => {
    const { on, off } = pair();
    const owner = await person(off);
    const accountant = await shared(off, owner, owner.personalId);
    expect((await on.app.request('/v1/expenses', { headers: accountant.on(owner.personalId) })).status).toBe(200);
    const { items } = await read(await on.app.request(`/v1/profiles/${owner.personalId}/accountants`, { headers: owner.auth }));
    expect(items).toHaveLength(1);
    expect((await on.app.request(`/v1/profiles/${owner.personalId}/accountants/${items[0].id}`, { method: 'DELETE', headers: owner.auth })).status).toBe(204);
  });
});
