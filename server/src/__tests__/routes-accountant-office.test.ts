import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1548 (epic MUT-1368, ADR-512 d3–d4, design §14–15): office members work the desk. With ACCOUNTANT_OFFICE on, a
 * partner (an OWNER member of the office) opens every client the office holds; staff wait for MUT-1549; anyone else,
 * a partner who left included, gets the 404 of a profile that was never theirs. Set-up names or creates the office.
 */
type H = AccountantHarness;
const harness = (on = true, store?: H['store']) => accountantHarness({ accountantOffice: on, ...(store ? { store } : {}) });
const setUp = (h: H, p: Person, body: unknown) => h.app.request('/v1/accountant-office', json(body, p.auth, 'PUT'));
const me = async (h: H, p: Person) => read(await h.app.request('/v1/me', { headers: p.auth }));
const clientIds = async (h: H, p: Person) => ((await read(await h.app.request('/v1/clients', { headers: p.auth }))).items as Array<{ profileId: string }>).map((r) => r.profileId);
const expensesStatus = async (h: H, p: Person, profileId: string) => (await h.app.request('/v1/expenses', { headers: p.on(profileId) })).status;

async function teamAccess(h: H, userId: string): Promise<void> {
  await h.store.features.grant({ userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
}

async function coOwner(h: H, officeId: string, p: Person): Promise<void> {
  const audit = { organizationId: officeId, actorType: 'SYSTEM' as const, actorId: null, action: 'membership.granted', entityType: 'membership', entityId: p.userId, requestId: null };
  expect((await h.store.memberships.grantOwner(p.userId, officeId, h.now(), 5, audit)).kind).toBe('granted');
}

/** An accountant with one client, whose office is a new Business profile set up through the API. */
async function officeWithClient(h: H) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  const accountant = await shared(h, owner, profileId);
  const res = await setUp(h, accountant, { name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  expect(res.status).toBe(200);
  const officeId = (await read(res)).office.profileId as string;
  return { owner, profileId, accountant, officeId };
}

describe('set-up (MUT-1548)', () => {
  it('names a new office: a Business profile marked as the office, holding the accountant’s client books', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeWithClient(h);
    expect(await h.store.accountantGrants.officeOf(accountant.userId)).toBe(officeId);
    expect((await h.store.accountantGrants.findActive(accountant.userId, profileId))?.officeOrganizationId).toBe(officeId);
    const body = await me(h, accountant);
    expect(body.office).toEqual({ profileId: officeId, role: 'OWNER' });
    const profile = (body.profiles as Array<{ id: string; accountantOffice?: boolean; name: string }>).find((p) => p.id === officeId);
    expect(profile).toMatchObject({ name: 'Dar Accounting', accountantOffice: true });
    expect(await clientIds(h, accountant)).toEqual([profileId]);
  });

  it('picks an owned Business profile; repeating it is 200, another office is 409, a profile not theirs 422', async () => {
    const h = harness();
    const owner = await person(h);
    const clientId = await businessOf(h, owner);
    const accountant = await shared(h, owner, clientId);
    const own = await businessOf(h, accountant, 'My Office');
    const other = await businessOf(h, accountant, 'Second');
    expect((await setUp(h, accountant, { profileId: accountant.personalId })).status).toBe(422);
    expect((await setUp(h, accountant, { profileId: clientId })).status).toBe(422);
    const picked = await setUp(h, accountant, { profileId: own });
    expect(picked.status).toBe(200);
    expect((await read(picked)).office).toEqual({ profileId: own, role: 'OWNER' });
    expect((await setUp(h, accountant, { profileId: own })).status).toBe(200);
    const again = await setUp(h, accountant, { profileId: other });
    expect(again.status).toBe(409);
    expect((await read(again)).error.details).toMatchObject({ reason: 'OFFICE_EXISTS', profileId: own });
    expect((await setUp(h, accountant, { name: 'Third', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).status).toBe(409);
  });

  it('is for accountants only (403), and 404 with ACCOUNTANT_OFFICE off; Me then has no office', async () => {
    const h = harness();
    const stranger = await person(h);
    const refused = await setUp(h, stranger, { name: 'Nope', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.code).toBe('ACCOUNTANT_NOT_APPROVED');
    expect((await me(h, stranger)).office).toBeNull();
    const off = harness(false);
    const p = await person(off);
    expect((await setUp(off, p, { name: 'Off', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).status).toBe(404);
    expect('office' in (await me(off, p))).toBe(false);
  });
});

describe('who works the desk (MUT-1548)', () => {
  it('a partner (co-owner of the office) opens every client the office holds and lists them', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeWithClient(h);
    await teamAccess(h, accountant.userId);
    const partner = await person(h, { displayName: 'Lina Partner' });
    await coOwner(h, officeId, partner);
    expect(await expensesStatus(h, partner, profileId)).toBe(200);
    expect(await clientIds(h, partner)).toEqual([profileId]);
    expect((await me(h, partner)).office).toEqual({ profileId: officeId, role: 'OWNER' });
    // The office's owner, who accepted, still opens it.
    expect(await expensesStatus(h, accountant, profileId)).toBe(200);
  });

  it('with ACCOUNTANT_OFFICE off the partner has no access; the accountant reads as before', async () => {
    const on = harness();
    const { profileId, accountant, officeId } = await officeWithClient(on);
    await teamAccess(on, accountant.userId);
    const partner = await person(on);
    await coOwner(on, officeId, partner);
    const off = harness(false, on.store);
    expect(await expensesStatus(off, partner, profileId)).toBe(404);
    expect(await clientIds(off, partner)).toEqual([]);
    expect(await expensesStatus(off, accountant, profileId)).toBe(200);
  });

  it('a co-owner works the desk only while the office’s owner holds team access', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeWithClient(h);
    await teamAccess(h, accountant.userId);
    const partner = await person(h);
    await coOwner(h, officeId, partner);
    await h.store.features.revoke({ userId: accountant.userId, feature: 'team_access', at: h.now(), audit: [] });
    expect(await expensesStatus(h, partner, profileId)).toBe(404);
    expect(await clientIds(h, partner)).toEqual([]);
    expect(await expensesStatus(h, accountant, profileId)).toBe(200);
  });

  it('staff (BOOKKEEPER) wait for MUT-1549, and a stranger is refused: both the 404 of a profile never theirs', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeWithClient(h);
    await teamAccess(h, accountant.userId);
    const staff = await person(h);
    const { membership } = await h.store.memberships.grant(staff.userId, officeId, h.now());
    expect(membership.role).toBe('BOOKKEEPER');
    expect(await expensesStatus(h, staff, profileId)).toBe(404);
    expect(await clientIds(h, staff)).toEqual([]);
    expect((await me(h, staff)).office).toEqual({ profileId: officeId, role: 'BOOKKEEPER' });
    const stranger = await person(h);
    expect(await expensesStatus(h, stranger, profileId)).toBe(404);
  });

  it('the person who accepted loses the client once they leave the office it belongs to', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeWithClient(h);
    await teamAccess(h, accountant.userId);
    const partner = await person(h);
    await coOwner(h, officeId, partner);
    // The grant was accepted by the accountant; hand it to the partner's acceptance to model a partner who later leaves.
    const grant = (await h.store.accountantGrants.findActive(accountant.userId, profileId))!;
    expect(grant.officeOrganizationId).toBe(officeId);
    expect(await h.store.memberships.revoke(partner.userId, officeId)).toBe(true);
    expect(await expensesStatus(h, partner, profileId)).toBe(404);
  });
});

describe('what the client owner sees (MUT-1548)', () => {
  it('Sharing names the office; the view audit on the client names the office, the office’s own keeps the person', async () => {
    const h = harness();
    const { owner, profileId, accountant, officeId } = await officeWithClient(h);
    await teamAccess(h, accountant.userId);
    const partner = await person(h);
    await coOwner(h, officeId, partner);
    const items = (await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.on(profileId) }))).items as Array<Record<string, unknown>>;
    expect(items[0]).toMatchObject({ status: 'active', office: { name: 'Dar Accounting' } });
    expect(await expensesStatus(h, partner, profileId)).toBe(200);
    const onClient = (await h.store.audit.listByOrganization(profileId, 200)).filter((e) => e.action === 'accountant.viewed');
    expect(onClient).toHaveLength(1);
    expect(onClient[0]).toMatchObject({ actorId: null, metadata: { officeOrganizationId: officeId } });
    const onOffice = (await h.store.audit.listByOrganization(officeId, 200)).filter((e) => e.action === 'accountant.viewed');
    expect(onOffice[0]).toMatchObject({ actorId: partner.userId, metadata: { clientProfileId: profileId } });
  });
});
