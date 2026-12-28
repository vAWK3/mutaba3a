import { describe, expect, it, vi } from 'vitest';
import type { AppDependencies } from '../app.js';
import { entitlementsFor } from '../billing/coverage.js';
import type { RegisterBusinessTeam } from '../identity/team-register.js';
import { identityApp, json, provisionPerson, read, refusal, type IdentityApp, type IdentityAppOptions } from './helpers/identity-app.js';

/**
 * MUT-2554 (ADR-799): a business made by an app has its owner from the start. The app sends its service token and the
 * person's Barmajiyat token; the owner is that token's person and nobody else.
 */
const SERVICE = 'mthool-service-token-with-at-least-32-chars';
const PATH = '/partner/v1/MTHOOL/profiles';

function setup(options: IdentityAppOptions & { register?: RegisterBusinessTeam } = {}) {
  const register = vi.fn<RegisterBusinessTeam>(options.register ?? (async () => true));
  const app: Partial<AppDependencies> = { partnerServiceTokens: { MTHOOL: SERVICE, MALAFAT: `malafat-${SERVICE}` }, registerBusinessTeam: register, ...(options.app ?? {}) };
  const h = identityApp({ signup: { open: true }, ...options, app });
  h.store.setStarterPlan(true);
  const headers = (token?: string) => ({ 'x-service-token': SERVICE, ...(token ? { authorization: `Bearer ${token}` } : {}) });
  return {
    ...h,
    register,
    make: (token: string | undefined, body: Record<string, unknown> = {}, path = PATH) => h.app.request(path, json({ externalTenantId: 't-1', displayName: 'Atelier', ...body }, headers(token))),
    list: (token?: string) => h.app.request('/partner/v1/MTHOOL/businesses', { headers: headers(token) }),
  };
}
type Setup = ReturnType<typeof setup>;

/** A person with an MTB3A account already connected to `uid`. */
async function linked(h: IdentityApp, uid: string) {
  const p = await provisionPerson(h);
  await h.store.barmajiyatIdentities.link({ uid, userId: p.id, proof: 'PASSWORD', at: h.now(), audit: [] });
  return p;
}
let seq = 0;
async function ownBusiness(h: Setup, userId: string, name = 'Old shop') {
  const made = await h.store.organizations.createOwned(userId, { name, slug: `own-${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: new Date(h.now().getTime() - 60_000 + seq) }, 10, { actorId: userId, requestId: null });
  if (made.kind !== 'created') throw new Error('not created');
  return made.organization.id;
}
async function standing(h: Setup, organizationId: string) {
  const organization = (await h.store.organizations.getById(organizationId))!;
  return (await entitlementsFor(h.store, [{ organization, malafatConnected: false }], h.now())).get(organizationId)!;
}
const chosenBy = async (h: Setup, userId: string) => (await h.store.billing.factsFor({ ownerUserIds: [userId], organizationIds: [] })).activeBusinesses?.get(userId) ?? [];
const auditOf = async (h: Setup, organizationId: string) => (await h.store.audit.listByOrganization(organizationId, 50)).map((e) => e.action);
const verified = { email: 'new.person@studio.example', emailVerified: true };

describe('the free plan’s one business (criterion 9)', () => {
  it('making a business in an app never freezes the one already used in MTB3A', async () => {
    const h = setup();
    const p = await linked(h, 'uid-9');
    const first = await ownBusiness(h, p.id);
    expect(await standing(h, first)).toMatchObject({ state: 'ACTIVE', source: 'STARTER' });

    const res = await h.make(h.token('uid-9'));
    expect(res.status, await res.clone().text()).toBe(201);
    const { profileId } = await read(res);

    expect(await standing(h, first)).toMatchObject({ state: 'ACTIVE', source: 'STARTER' });
    expect(await standing(h, profileId)).toMatchObject({ state: 'READ_ONLY', planLimit: true });
    expect(await chosenBy(h, p.id)).toEqual([first]);
    expect(await auditOf(h, first)).toContain('billing.active_businesses_chosen');
  });

  it('a choice the person already made stays theirs', async () => {
    const h = setup();
    const p = await linked(h, 'uid-9');
    const a = await ownBusiness(h, p.id, 'A');
    const b = await ownBusiness(h, p.id, 'B');
    await h.store.billing.setActiveBusinesses(p.id, [b], h.now(), []);
    expect((await h.make(h.token('uid-9'))).status).toBe(201);
    expect(await chosenBy(h, p.id)).toEqual([b]);
    expect((await standing(h, b)).state).toBe('ACTIVE');
    expect((await standing(h, a)).state).toBe('READ_ONLY');
  });

  it('someone already past the count still has their choice to make', async () => {
    const h = setup();
    const p = await linked(h, 'uid-9');
    await ownBusiness(h, p.id, 'A');
    await ownBusiness(h, p.id, 'B');
    expect((await h.make(h.token('uid-9'))).status).toBe(201);
    expect(await chosenBy(h, p.id)).toEqual([]);
  });

  it('a person’s first business is simply open, and the app is served on a read-only one too', async () => {
    const h = setup();
    const p = await linked(h, 'uid-9');
    const one = (await read(await h.make(h.token('uid-9')))).profileId;
    expect((await standing(h, one)).state).toBe('ACTIVE');
    const two = (await read(await h.make(h.token('uid-9'), { externalTenantId: 't-2' }))).profileId;
    expect((await standing(h, one)).state).toBe('ACTIVE');
    expect((await standing(h, two)).state).toBe('READ_ONLY');
    expect(await chosenBy(h, p.id)).toEqual([one]);
    const again = await h.make(h.token('uid-9'), { externalTenantId: 't-2' });
    expect(await read(again)).toMatchObject({ created: false, profileId: two, owner: 'SET' });
  });
});

describe('POST /partner/v1/{provider}/profiles with the person’s Barmajiyat token', () => {
  it('a connected person owns the new business at once, with its connection and audit', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    const res = await h.make(h.token('uid-1'));
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body).toMatchObject({ created: true, owner: 'SET', teamRegistered: true, integration: { externalTenantId: 't-1', status: 'CONNECTED' } });
    const org = (await h.store.organizations.getById(body.profileId))!;
    expect(org).toMatchObject({ ownerUserId: p.id, profileType: 'BUSINESS', personalOwnerUserId: null, name: 'Atelier' });
    expect((await h.store.memberships.find(p.id, org.id))?.role).toBe('OWNER');
    expect((await h.store.users.getById(p.id))?.businessAt).toEqual(h.now());
    expect(await auditOf(h, org.id)).toEqual(expect.arrayContaining(['organization.provisioned_for_partner', 'organization.created', 'membership.granted']));
    expect(h.register).toHaveBeenCalledExactlyOnceWith({ organizationId: org.id, uid: 'uid-1', name: 'Atelier' });
  });

  it('someone new gets an MTB3A account on the free plan: no trial, no pilot, connected to their Barmajiyat account', async () => {
    const h = setup();
    const res = await h.make(h.token('uid-new', verified), { locale: 'he' });
    expect(res.status, await res.clone().text()).toBe(201);
    const { profileId } = await read(res);
    const user = (await h.store.users.findByEmail(verified.email))!;
    expect(user).toMatchObject({ status: 'ACTIVE', locale: 'he' });
    expect((await h.linkOf(user.id))?.uid).toBe('uid-new');
    const facts = await h.store.billing.factsFor({ ownerUserIds: [user.id], organizationIds: [profileId] });
    expect(facts.trialStarts.get(user.id) ?? null).toBeNull();
    expect(facts.grants).toEqual([]);
    expect(await standing(h, profileId)).toMatchObject({ state: 'ACTIVE', source: 'STARTER' });
    expect((await h.store.organizations.getById(profileId))?.ownerUserId).toBe(user.id);
  });

  it('while accounts wait for review, the business is still made with its owner', async () => {
    const h = setup({ signup: { open: false } });
    const res = await h.make(h.token('uid-new', { email: 'x@gmail.com', emailVerified: true }));
    expect(res.status).toBe(201);
    expect((await h.store.users.findByEmail('x@gmail.com'))?.status).toBe('PENDING_REVIEW');
  });

  it('a new business without a person is refused, and nothing is made', async () => {
    const h = setup();
    expect(await refusal(await h.make(undefined), 422)).toEqual({ code: 'VALIDATION_FAILED', reason: 'OWNER_REQUIRED' });
    expect(await h.store.integrations.findByProviderAndTenant('MTHOOL', 't-1')).toBeNull();
    expect(await h.store.organizations.list()).toEqual([]);
  });

  it('a sign-in over 10 minutes old has its own answer and makes nothing', async () => {
    const h = setup();
    await linked(h, 'uid-1');
    const before = (await h.store.organizations.list()).length;
    expect(await refusal(await h.make(h.token('uid-1', { ageMinutes: 20 })), 401)).toEqual({ code: 'UNAUTHENTICATED', reason: 'TOKEN_STALE' });
    expect(await refusal(await h.make('not-a-real-barmajiyat-token'), 401)).toEqual({ code: 'UNAUTHENTICATED', reason: 'TOKEN_INVALID' });
    h.keysDown.value = true;
    expect((await refusal(await h.make(h.token('uid-1')), 503)).code).toBe('SERVICE_UNAVAILABLE');
    expect((await h.store.organizations.list()).length).toBe(before);
  });

  it('the service token comes first: a person’s token alone opens nothing', async () => {
    const h = setup();
    await linked(h, 'uid-1');
    const res = await h.app.request(PATH, json({ externalTenantId: 't-1', displayName: 'X' }, { authorization: `Bearer ${h.token('uid-1')}` }));
    expect((await refusal(res, 401)).code).toBe('SERVICE_UNAUTHORIZED');
  });

  it('is 503 for a person’s token while Sign in with Barmajiyat is off here', async () => {
    const h = setup({ app: { identityVerifier: null, partnerServiceTokens: { MTHOOL: SERVICE } } });
    expect((await refusal(await h.make(h.token('uid-1')), 503)).code).toBe('SERVICE_UNAVAILABLE');
  });

  it('never matches by address: an MTB3A account that is not connected is refused, connected first, then it works', async () => {
    const h = setup();
    const p = await provisionPerson(h);
    const claims = { email: p.email, emailVerified: true };
    expect(await refusal(await h.make(h.token('uid-2', claims)), 409)).toEqual({ code: 'CONFLICT', reason: 'ACCOUNT_EXISTS' });
    expect(await h.store.integrations.findByProviderAndTenant('MTHOOL', 't-1')).toBeNull();
    await h.store.barmajiyatIdentities.link({ uid: 'uid-2', userId: p.id, proof: 'PASSWORD', at: h.now(), audit: [] });
    const body = await read(await h.make(h.token('uid-2', claims)));
    expect((await h.store.organizations.getById(body.profileId))?.ownerUserId).toBe(p.id);
  });

  it('an address Barmajiyat has not verified starts no account', async () => {
    const h = setup();
    expect(await refusal(await h.make(h.token('uid-3', { email: 'a@b.example', emailVerified: false })), 401)).toEqual({ code: 'UNAUTHENTICATED', reason: 'EMAIL_NOT_VERIFIED' });
    expect(await h.store.users.findByEmail('a@b.example')).toBeNull();
  });

  it('starts no account while signup is closed', async () => {
    const h = setup({ signup: { enabled: false } });
    expect((await refusal(await h.make(h.token('uid-3', verified)), 404)).code).toBe('NOT_FOUND');
    expect(await h.store.users.findByEmail(verified.email)).toBeNull();
  });

  it('an account that can’t be used owns nothing new', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    h.patch(p.id, { status: 'DISABLED' });
    expect(await refusal(await h.make(h.token('uid-1')), 409)).toEqual({ code: 'CONFLICT', reason: 'ACCOUNT_UNAVAILABLE' });
    expect(await h.store.integrations.findByProviderAndTenant('MTHOOL', 't-1')).toBeNull();
  });

  it('takes no owner from the body', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    const other = await linked(h, 'uid-other');
    const body = await read(await h.make(h.token('uid-1'), { ownerUserId: other.id, owner: 'uid-other', email: other.email }));
    expect((await h.store.organizations.getById(body.profileId))?.ownerUserId).toBe(p.id);
  });

  it('answers the stored state: the owner again, someone else, no person', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    await linked(h, 'uid-2');
    const { profileId } = await read(await h.make(h.token('uid-1')));
    expect(await read(await h.make(h.token('uid-1'), { displayName: 'Other name' }))).toMatchObject({ created: false, profileId, owner: 'SET', teamRegistered: true });
    // An account comes with its Personal profile, so a new person would show here.
    const profiles = (await h.store.organizations.list()).length;
    for (const token of [h.token('uid-2'), h.token('uid-stranger', verified), undefined]) {
      const res = await h.make(token);
      expect(res.status).toBe(200);
      const body = await read(res);
      expect(body).toMatchObject({ created: false, profileId, owner: 'KEPT' });
      expect(body).not.toHaveProperty('teamRegistered');
    }
    expect((await h.store.organizations.list()).length).toBe(profiles);
    expect((await h.store.organizations.getById(profileId))).toMatchObject({ ownerUserId: p.id, name: 'Atelier' });
  });

  it('an old business with no owner stays so: only the operator gives it one', async () => {
    const h = setup();
    await linked(h, 'uid-1');
    const org = await h.store.organizations.create({ name: 'Old', slug: 'old', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    await h.store.integrations.connect({ organizationId: org.id, provider: 'MTHOOL', externalTenantId: 't-1', displayName: 'Old', connectedByApiKeyId: null, at: h.now() });
    expect(await read(await h.make(h.token('uid-1')))).toMatchObject({ created: false, profileId: org.id, owner: 'NONE' });
    expect(await read(await h.make(undefined))).toMatchObject({ owner: 'NONE' });
    expect((await h.store.organizations.getById(org.id))?.ownerUserId).toBeNull();
    expect(h.register).not.toHaveBeenCalled();
  });

  it('a firm’s named owner did not make it: KEPT, and no team is made for the firm (ADR-795 d8)', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    const org = await h.store.organizations.create({ name: 'Firm', slug: 'firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    await h.store.integrations.connect({ organizationId: org.id, provider: 'MTHOOL', externalTenantId: 't-1', displayName: 'Firm', connectedByApiKeyId: null, at: h.now() });
    await h.store.memberships.grant(p.id, org.id, h.now());
    expect((await h.store.organizations.getById(org.id))?.firmOwnerUserId).toBe(p.id);
    const body = await read(await h.make(h.token('uid-1')));
    expect(body).toMatchObject({ created: false, profileId: org.id, owner: 'KEPT' });
    expect(body).not.toHaveProperty('teamRegistered');
    expect(h.register).not.toHaveBeenCalled();
  });

  it('two calls at once make one account and one business', async () => {
    const h = setup();
    const token = h.token('uid-new', verified);
    const answers = await Promise.all([h.make(token), h.make(token)]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 201]);
    const [a, b] = await Promise.all(answers.map(read));
    expect(a.profileId).toBe(b.profileId);
    expect((await h.store.organizations.list()).filter((o) => o.personalOwnerUserId === null)).toHaveLength(1);
  });

  it('the Team service being down never fails the call', async () => {
    const h = setup({ register: async () => false });
    await linked(h, 'uid-1');
    const res = await h.make(h.token('uid-1'));
    expect(res.status).toBe(201);
    expect(await read(res)).toMatchObject({ owner: 'SET', teamRegistered: false });
  });
});

describe('picking a business the person already has', () => {
  it('connects it, with its owner and no second business', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    const mine = await ownBusiness(h, p.id);
    const res = await h.make(h.token('uid-1'), { profileId: mine });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject({ created: false, profileId: mine, owner: 'SET', teamRegistered: true, integration: { externalTenantId: 't-1' } });
    expect(await auditOf(h, mine)).toContain('organization.partner_connected');
    expect((await h.store.organizations.getById(mine))?.name).toBe('Old shop');
    expect(await read(await h.make(h.token('uid-1'), { profileId: mine }))).toMatchObject({ created: false, profileId: mine, owner: 'SET' });
  });

  it('is a plain 404 for another person’s, a co-owned one, their Personal profile or an unknown id', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    const other = await linked(h, 'uid-2');
    const theirs = await ownBusiness(h, other.id);
    await h.store.memberships.grantOwner(p.id, theirs, h.now(), 5, { organizationId: theirs, actorType: 'ADMIN', actorId: null, action: 'membership.granted', entityType: 'user', entityId: p.id, requestId: null });
    const personal = (await h.store.organizations.listOwnedBy(p.id)).find((o) => o.personalOwnerUserId)!.id;
    for (const profileId of [theirs, personal, '00000000-0000-4000-8000-000000000000']) {
      expect((await refusal(await h.make(h.token('uid-1'), { profileId }), 404)).code).toBe('NOT_FOUND');
    }
    expect(await h.store.integrations.findByProviderAndTenant('MTHOOL', 't-1')).toBeNull();
  });

  it('refuses one connected to another tenant, one that was disconnected, and a tenant that has another business', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    const a = await ownBusiness(h, p.id, 'A');
    const b = await ownBusiness(h, p.id, 'B');
    await h.make(h.token('uid-1'), { profileId: a, externalTenantId: 't-a' });
    expect((await refusal(await h.make(h.token('uid-1'), { profileId: a, externalTenantId: 't-z' }), 409)).reason).toBe('PROFILE_CONNECTED');
    expect((await refusal(await h.make(h.token('uid-1'), { profileId: b, externalTenantId: 't-a' }), 409)).reason).toBe('TENANT_CONNECTED');
    const row = (await h.store.integrations.findByOrganizationAndProvider(a, 'MTHOOL'))!;
    await h.store.integrations.disconnect(row.id, h.now());
    expect((await refusal(await h.make(h.token('uid-1'), { profileId: a, externalTenantId: 't-a' }), 409)).reason).toBe('DISCONNECTED');
    expect((await refusal(await h.make(h.token('uid-1'), { profileId: a, externalTenantId: 't-z' }), 409)).reason).toBe('DISCONNECTED');
  });

  it('needs the person, makes no account, and is not Malafat’s', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    const mine = await ownBusiness(h, p.id);
    expect((await refusal(await h.make(undefined, { profileId: mine }), 422)).reason).toBe('OWNER_REQUIRED');
    expect((await refusal(await h.make(h.token('uid-new', verified), { profileId: mine }), 404)).code).toBe('NOT_FOUND');
    expect(await h.store.users.findByEmail(verified.email)).toBeNull();
    const malafat = await h.app.request('/partner/v1/MALAFAT/profiles', json({ externalTenantId: 'm-1', displayName: 'X', profileId: mine }, { 'x-service-token': `malafat-${SERVICE}`, authorization: `Bearer ${h.token('uid-1')}` }));
    expect((await refusal(malafat, 409)).reason).toBe('OPERATOR_ONLY');
  });
});

describe('GET /partner/v1/{provider}/businesses', () => {
  it('lists the businesses the person created, with this app’s own tenant id only', async () => {
    const h = setup();
    const p = await linked(h, 'uid-1');
    const other = await linked(h, 'uid-2');
    await ownBusiness(h, other.id, 'Not mine');
    const a = await ownBusiness(h, p.id, 'A');
    const b = await ownBusiness(h, p.id, 'B');
    await h.make(h.token('uid-1'), { profileId: a, externalTenantId: 't-a' });
    await h.store.integrations.connect({ organizationId: b, provider: 'MALAFAT', externalTenantId: 'secret-tenant', displayName: 'M', connectedByApiKeyId: null, at: h.now() });
    const res = await h.list(h.token('uid-1'));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({
      account: 'CONNECTED',
      items: [
        { profileId: a, name: 'A', connection: 'CONNECTED', externalTenantId: 't-a' },
        { profileId: b, name: 'B', connection: 'NONE', externalTenantId: null },
      ],
    });
  });

  it('MUT-2723: a firm run through Malafat is listed for its main owner alone, who connects it; its other partner gets a plain 404', async () => {
    const h = setup();
    const main = await linked(h, 'uid-1');
    const partner = await linked(h, 'uid-2');
    const firm = await h.store.organizations.create({ name: 'Sader Law', slug: 'sader', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    await h.store.integrations.connect({ organizationId: firm.id, provider: 'MALAFAT', externalTenantId: 'secret-tenant', displayName: 'M', connectedByApiKeyId: null, at: h.now() });
    await h.store.memberships.grant(main.id, firm.id, h.now());
    await h.store.memberships.grant(partner.id, firm.id, h.now());
    expect(await read(await h.list(h.token('uid-1')))).toEqual({ account: 'CONNECTED', items: [{ profileId: firm.id, name: 'Sader Law', connection: 'NONE', externalTenantId: null }] });
    expect(await read(await h.list(h.token('uid-2')))).toEqual({ account: 'CONNECTED', items: [] });
    expect((await refusal(await h.make(h.token('uid-2'), { profileId: firm.id }), 404)).code).toBe('NOT_FOUND');

    const picked = await h.make(h.token('uid-1'), { profileId: firm.id });
    expect(picked.status, await picked.clone().text()).toBe(200);
    expect(await read(picked)).toMatchObject({ created: false, profileId: firm.id, owner: 'KEPT', integration: { externalTenantId: 't-1', status: 'CONNECTED' } });
    expect(await read(await h.make(h.token('uid-1'), { profileId: firm.id }))).toMatchObject({ created: false, profileId: firm.id });
    expect((await auditOf(h, firm.id)).filter((a) => a === 'organization.partner_connected')).toHaveLength(1);
    // Malafat's own connection is still the operator's.
    const malafat = await h.app.request('/partner/v1/MALAFAT/profiles', json({ externalTenantId: 'm-9', displayName: 'X', profileId: firm.id }, { 'x-service-token': `malafat-${SERVICE}`, authorization: `Bearer ${h.token('uid-1')}` }));
    expect((await refusal(malafat, 409)).reason).toBe('OPERATOR_ONLY');
  });

  it('says when there is no account, and when one must be connected first', async () => {
    const h = setup();
    const p = await provisionPerson(h);
    expect(await read(await h.list(h.token('uid-new', verified)))).toEqual({ account: 'NONE', items: [] });
    expect(await read(await h.list(h.token('uid-2', { email: p.email, emailVerified: true })))).toEqual({ account: 'CONNECT_FIRST', items: [] });
    // Not verified: nothing is said about the address.
    expect(await read(await h.list(h.token('uid-3', { email: p.email, emailVerified: false })))).toEqual({ account: 'NONE', items: [] });
    expect(await h.store.users.findByEmail(verified.email)).toBeNull();
  });

  it('needs both tokens, and a recent sign-in', async () => {
    const h = setup();
    await linked(h, 'uid-1');
    expect(await refusal(await h.list(), 401)).toEqual({ code: 'UNAUTHENTICATED', reason: 'TOKEN_INVALID' });
    expect((await refusal(await h.list(h.token('uid-1', { ageMinutes: 20 })), 401)).reason).toBe('TOKEN_STALE');
    expect((await refusal(await h.app.request('/partner/v1/MTHOOL/businesses', { headers: { authorization: `Bearer ${h.token('uid-1')}` } }), 401)).code).toBe('SERVICE_UNAUTHORIZED');
  });
});
