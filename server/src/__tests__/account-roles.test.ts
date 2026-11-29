import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-787 (ADR-363): account roles. `accountant` is the operator's role, set and cleared with desk approval; `business`
 * is the person's own choice (signup, a business profile, or You › Account). A client-book grant alone gives neither.
 * `/v1/me` carries both as `roles`; PATCH /v1/me/roles changes `business` only.
 */
const rolesOf = async (h: AccountantHarness, who: Person) => (await read(await h.app.request('/v1/me', { headers: who.auth }))).user.roles;
const setBusiness = (h: AccountantHarness, who: Person, body: unknown) => h.app.request('/v1/me/roles', json(body, who.auth, 'PATCH'));
const choose = (h: AccountantHarness, who: Person, body: unknown) => h.app.request('/v1/me/signup-choice', json(body, who.auth));
const approve = (h: AccountantHarness, who: Person, enabled: boolean) =>
  h.store.provision.setApproval({ userId: who.userId, enabled, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
const later = (h: AccountantHarness) => h.setNow(new Date(h.now().getTime() + 60_000));

describe('account roles (MUT-787)', () => {
  it('sets the accountant role with the desk approval, and clears it with the approval', async () => {
    const h = accountantHarness({ store: new MemoryLedgerStore({ starterPlan: true }), accountantProvisioning: true });
    const accountant = await person(h, { sharing: false, displayName: 'Hadi Khatib' });

    await approve(h, accountant, true);
    expect((await h.store.users.getById(accountant.userId))?.accountantAt).not.toBeNull();

    await approve(h, accountant, false);
    expect((await h.store.users.getById(accountant.userId))?.accountantAt).toBeNull();
  });

  it('starts with neither role', async () => {
    const h = accountantHarness({ store: new MemoryLedgerStore({ starterPlan: true }), accountantProvisioning: true });
    const who = await person(h, { sharing: false, displayName: 'Lina Qasem' });
    const user = await h.store.users.getById(who.userId);
    expect(user?.businessAt).toBeNull();
    expect(user?.accountantAt).toBeNull();
  });

  it('reports roles on /v1/me, with a grant alone not counting as accountant', async () => {
    const h = accountantHarness({ store: new MemoryLedgerStore({ starterPlan: true }), accountantProvisioning: true, accountantAccess: true });
    const who = await person(h, { sharing: false, displayName: 'Rami Nasr' });
    const res = await h.app.request('/v1/me', { headers: who.auth });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.user.roles).toEqual({ business: false, accountant: false, choiceMade: false });
  });

  it('a person holding a client-book grant, never approved, is not an accountant', async () => {
    const h = accountantHarness();
    const owner = await person(h, { displayName: 'Rana Haddad' });
    const studio = await businessOf(h, owner);
    const holder = await shared(h, owner, studio);
    expect((await h.store.accountantGrants.listActiveByAccountant(holder.userId)).length).toBe(1);
    expect((await rolesOf(h, holder)).accountant).toBe(false);
  });

  it('creating a business profile gives the business role, and a second one keeps the first time', async () => {
    const h = accountantHarness();
    const who = await person(h, { sharing: false });
    expect((await rolesOf(h, who)).business).toBe(false);

    await businessOf(h, who, 'Haddad Studio');
    const first = (await h.store.users.getById(who.userId))!.businessAt;
    expect(first?.toISOString()).toBe(h.now().toISOString());
    expect(await rolesOf(h, who)).toEqual({ business: true, accountant: false, choiceMade: true });

    later(h);
    await businessOf(h, who, 'Haddad Studio 2');
    expect((await h.store.users.getById(who.userId))!.businessAt?.toISOString()).toBe(first?.toISOString());
  });

  it('creating a personal profile leaves the business role off', async () => {
    const h = accountantHarness();
    const who = await person(h, { sharing: false });
    const res = await h.app.request('/v1/profiles', json({ name: 'Home', type: 'PERSONAL', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...who.auth, ...idem() }));
    expect(res.status).toBe(201);
    expect((await rolesOf(h, who)).business).toBe(false);
  });

  it('changing a profile to BUSINESS gives the business role; renaming one does not', async () => {
    const h = accountantHarness();
    const who = await person(h, { sharing: false });
    const created = await read(await h.app.request('/v1/profiles', json({ name: 'Side work', type: 'PERSONAL', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...who.auth, ...idem() })));

    const renamed = await read(await h.app.request(`/v1/profiles/${created.id as string}`, json({ name: 'Side work 2' }, { ...who.auth, 'if-match': String(created.version) }, 'PATCH')));
    expect((await rolesOf(h, who)).business).toBe(false);

    const res = await h.app.request(`/v1/profiles/${created.id as string}`, json({ type: 'BUSINESS' }, { ...who.auth, 'if-match': String(renamed.profile.version) }, 'PATCH'));
    expect(res.status).toBe(200);
    expect((await rolesOf(h, who)).business).toBe(true);
  });

  it('the person turns the business role on and off under You, and the accountant role stays as it was', async () => {
    const h = accountantHarness();
    const who = await person(h, { sharing: false });
    await approve(h, who, true);

    const on = await setBusiness(h, who, { business: true });
    expect(on.status).toBe(200);
    expect(await read(on)).toEqual({ business: true, accountant: true, choiceMade: true });
    expect(await rolesOf(h, who)).toEqual({ business: true, accountant: true, choiceMade: true });

    const off = await setBusiness(h, who, { business: false });
    expect(off.status).toBe(200);
    expect(await read(off)).toEqual({ business: false, accountant: true, choiceMade: true });
    const after = (await h.store.users.getById(who.userId))!;
    expect(after.businessAt).toBeNull();
    // off is a private choice: the phone doesn't ask the signup choice again
    expect(after.privateChosenAt).not.toBeNull();
  });

  it('turning the business role on again keeps the first time', async () => {
    const h = accountantHarness();
    const who = await person(h, { sharing: false });
    await setBusiness(h, who, { business: true });
    const first = (await h.store.users.getById(who.userId))!.businessAt;
    later(h);
    await setBusiness(h, who, { business: true });
    expect((await h.store.users.getById(who.userId))!.businessAt?.toISOString()).toBe(first?.toISOString());
  });

  it('refuses the accountant role from the person (it is the operator’s), and a body without business', async () => {
    const h = accountantHarness();
    const who = await person(h, { sharing: false });
    expect((await setBusiness(h, who, { accountant: true })).status).toBe(422);
    expect((await setBusiness(h, who, { business: true, accountant: true })).status).toBe(422);
    expect((await setBusiness(h, who, {})).status).toBe(422);
    expect(await rolesOf(h, who)).toEqual({ business: false, accountant: false, choiceMade: false });
  });

  it('needs a session', async () => {
    const h = accountantHarness();
    const res = await h.app.request('/v1/me/roles', json({ business: true }, {}, 'PATCH'));
    expect(res.status).toBe(401);
  });

  it('clearing the operator approval leaves the person’s client-book grants and their business role', async () => {
    const h = accountantHarness();
    const owner = await person(h, { displayName: 'Rana Haddad' });
    const studio = await businessOf(h, owner);
    const accountant = await shared(h, owner, studio);
    await setBusiness(h, accountant, { business: true });
    await approve(h, accountant, true);
    expect(await rolesOf(h, accountant)).toEqual({ business: true, accountant: true, choiceMade: true });

    await approve(h, accountant, false);
    expect(await rolesOf(h, accountant)).toEqual({ business: true, accountant: false, choiceMade: true });
    expect((await h.store.accountantGrants.listActiveByAccountant(accountant.userId)).map((g) => g.organizationId)).toEqual([studio]);
  });

  describe('the signup choice (POST /v1/me/signup-choice)', () => {
    it('private records the choice without the business role', async () => {
      const h = accountantHarness();
      const who = await person(h, { sharing: false });
      const res = await choose(h, who, { choice: 'private' });
      expect(res.status).toBe(200);
      expect(await read(res)).toEqual({ business: false, accountant: false, choiceMade: true });
      expect(await rolesOf(h, who)).toEqual({ business: false, accountant: false, choiceMade: true });
    });

    it('business gives the business role and makes the choice', async () => {
      const h = accountantHarness();
      const who = await person(h, { sharing: false });
      const res = await choose(h, who, { choice: 'business' });
      expect(res.status).toBe(200);
      expect(await read(res)).toEqual({ business: true, accountant: false, choiceMade: true });
    });

    it('business after private adds the role; private after business never takes it away', async () => {
      const h = accountantHarness();
      const who = await person(h, { sharing: false });
      await choose(h, who, { choice: 'private' });
      expect(await read(await choose(h, who, { choice: 'business' }))).toEqual({ business: true, accountant: false, choiceMade: true });
      expect(await read(await choose(h, who, { choice: 'private' }))).toEqual({ business: true, accountant: false, choiceMade: true });
    });

    it('a repeat keeps the first time of each side', async () => {
      const h = accountantHarness();
      const who = await person(h, { sharing: false });
      await choose(h, who, { choice: 'private' });
      await choose(h, who, { choice: 'business' });
      const first = (await h.store.users.getById(who.userId))!;
      later(h);
      await choose(h, who, { choice: 'private' });
      await choose(h, who, { choice: 'business' });
      const again = (await h.store.users.getById(who.userId))!;
      expect(again.privateChosenAt?.toISOString()).toBe(first.privateChosenAt?.toISOString());
      expect(again.businessAt?.toISOString()).toBe(first.businessAt?.toISOString());
    });

    it('leaves the accountant role as the operator set it', async () => {
      const h = accountantHarness();
      const who = await person(h, { sharing: false });
      await approve(h, who, true);
      expect(await read(await choose(h, who, { choice: 'private' }))).toEqual({ business: false, accountant: true, choiceMade: true });
    });

    it('refuses anything but business or private, and needs a session', async () => {
      const h = accountantHarness();
      const who = await person(h, { sharing: false });
      expect((await choose(h, who, { choice: 'accountant' })).status).toBe(422);
      expect((await choose(h, who, {})).status).toBe(422);
      expect((await choose(h, who, { choice: 'business', extra: true })).status).toBe(422);
      expect((await h.app.request('/v1/me/signup-choice', json({ choice: 'business' }))).status).toBe(401);
      expect((await rolesOf(h, who)).choiceMade).toBe(false);
    });

    it('a business profile makes the choice too', async () => {
      const h = accountantHarness();
      const who = await person(h, { sharing: false });
      await businessOf(h, who);
      expect((await rolesOf(h, who)).choiceMade).toBe(true);
    });
  });
});
