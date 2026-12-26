import { beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNTANT_INVITE_TTL_MS } from '../accountants/grants.js';
import { SCOPES } from '../auth/scopes.js';
import { accountantHarness, ADMIN, expenseOn, idem, json, person, read, receiptedExpenseOn, receiptOnExpense, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-2657: who reads GET /v1/matters. An accountant with a live grant already reads the matter's name and client
 * (GET /v1/projects), its fee, collected and to collect (GET /v1/summaries/projects/{id}) and its receipted expenses,
 * so matters follow the same rule. The Malafat link is the firm's, never theirs.
 */

const TEMPLATE = 'https://office.malafat.app/matters/{id}';
const ref = (externalId: string) => ({ provider: 'MALAFAT', externalId });

interface Client {
  owner: Person;
  profileId: string;
  matterId: string;
}

let h: AccountantHarness;
let a: Client;
let b: Client;
let accountantA: Person;
let accountantB: Person;

/** A business connected to Malafat (MTB3A holds the money), with one matter Malafat has: fee 1000, 300 in, 40 and 7 spent. */
async function connectedClient(name: string, client: string, externalId: string): Promise<Client> {
  const owner = await person(h, { displayName: `${name} Owner` });
  // A firm the operator set up: a profile a person creates cannot hold a key.
  const org = await h.app.request('/admin/v1/organizations', json({ name, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN));
  expect(org.status, await org.clone().text()).toBe(201);
  const profileId = (await read(org)).id as string;
  const keyRes = await h.app.request(`/admin/v1/organizations/${profileId}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, ADMIN));
  expect(keyRes.status, await keyRes.clone().text()).toBe(201);
  const key = { authorization: `Bearer ${(await read(keyRes)).secret as string}` };
  const made = async (path: string, body: unknown, headers: Record<string, string>) => {
    const res = await h.app.request(path, json(body, { ...headers, ...idem() }));
    expect([200, 201], await res.clone().text()).toContain(res.status);
    return read(res);
  };
  await made('/v1/integration/bind', { provider: 'MALAFAT', externalTenantId: `tenant-${externalId}`, displayName: name }, key);
  await h.store.memberships.grant(owner.userId, profileId, h.now());
  const owned = await h.app.request(`/admin/v1/organizations/${profileId}`, json({ firmEnabled: true, ownerUserIds: [owner.userId] }, ADMIN, 'PATCH'));
  expect(owned.status, await owned.clone().text()).toBe(200);
  await h.store.organizations.setMoneyOwnerMtb3a({ id: profileId, enabled: true, at: h.now(), audit: [] });
  const customer = await made('/v1/customers', { name: client, externalReference: ref(`c-${externalId}`) }, key);
  const matter = await made('/v1/projects', { name: `${client} lease`, customerId: customer.id, currency: 'ILS', externalReference: ref(externalId) }, key);
  const fee = { projectId: matter.id, amount: '1000.00', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: '2026-11-01', paymentTerms: 'EOM', installments: [{ label: 'Fee', amount: '1000.00', trigger: { type: 'IMMEDIATE' }, dueDate: '2026-11-30' }] };
  const preview = await read(await h.app.request('/v1/agreements/preview', json(fee, key)));
  await made('/v1/agreements', { ...fee, previewToken: preview.previewToken }, key);
  await made('/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', customerId: customer.id, projectId: matter.id, occurredOn: '2026-11-02', method: 'CASH' }, owner.on(profileId));
  const receipted = await made('/v1/expenses', { occurredOn: '2026-11-01', amount: '40.00', currency: 'ILS', title: 'Court fee', projectId: matter.id }, owner.on(profileId));
  await receiptOnExpense(h, owner, profileId, receipted.id);
  await made('/v1/expenses', { occurredOn: '2026-11-01', amount: '7.00', currency: 'ILS', title: 'No paper', projectId: matter.id }, owner.on(profileId));
  const link = await h.app.request('/v1/integration/matter-link', json({ template: TEMPLATE }, key, 'PUT'));
  expect(link.status, await link.clone().text()).toBe(200);
  return { owner, profileId, matterId: matter.id };
}

const matters = (p: Person, profileId: string) => h.app.request('/v1/matters', { headers: p.on(profileId) });
const items = async (p: Person, profileId: string): Promise<Loose[]> => {
  const res = await matters(p, profileId);
  expect(res.status, await res.clone().text()).toBe(200);
  return (await read(res)).items;
};
/** The owner of a firm the operator set up has no invite page of their own, so the grant is made on the store. */
async function granted(client: Client, accountant?: Person): Promise<Person> {
  const acc = accountant ?? (await person(h, { displayName: 'Hadi Accountant' }));
  const tokenDigest = `digest-${acc.userId}-${client.profileId}`;
  const invited = await h.store.accountantGrants.invite({ organizationId: client.profileId, inviteEmail: acc.email, locale: 'en', invitedByUserId: client.owner.userId, tokenDigest, at: h.now(), expiresAt: new Date(h.now().getTime() + ACCOUNTANT_INVITE_TTL_MS), max: 5, auditFor: () => [] });
  expect(invited.kind).toBe('created');
  if (accountant) return acc;
  expect((await h.store.accountantGrants.accept({ tokenDigest, accountantUserId: acc.userId, at: h.now(), auditFor: () => [] }))?.kind).toBe('accepted');
  return acc;
}

const refusedAsNoGrant = async (res: Response) => {
  expect(res.status).toBe(404);
  const body = await read(res);
  expect(body.error).toMatchObject({ code: 'NOT_FOUND', message: 'Profile not found' });
  expect(JSON.stringify(body)).not.toContain('lease');
};

beforeAll(async () => {
  h = accountantHarness({ projectsV2: true });
  a = await connectedClient('Sader Law', 'Haddad', 'm-a');
  b = await connectedClient('Khoury Law', 'Nassar', 'm-b');
  accountantA = await granted(a);
  accountantB = await granted(b);
});

describe('GET /v1/matters for an accountant (MUT-2657)', () => {
  it('reads that client’s matters and money, expenses as they see them elsewhere, with no Malafat link', async () => {
    const [own] = await items(a.owner, a.profileId);
    expect(own).toMatchObject({ id: a.matterId, url: 'https://office.malafat.app/matters/m-a', byCurrency: [{ currency: 'ILS', fee: { amount: '1000.00', monthly: false }, collected: '300.00', toCollect: '700.00', expenses: '47.00' }] });
    const list = await items(accountantA, a.profileId);
    expect(list).toHaveLength(1);
    // Only the expense with a receipt (ADR-258).
    expect(list[0]).toMatchObject({ id: a.matterId, customerName: 'Haddad', url: null, byCurrency: [{ currency: 'ILS', fee: { amount: '1000.00', monthly: false }, collected: '300.00', toCollect: '700.00', expenses: '40.00' }] });
    expect(JSON.stringify(list)).not.toContain('office.malafat.app');
  });

  it('gives nothing matters carry that the project reads did not already give them', async () => {
    const get = async (path: string) => read(await h.app.request(path, { headers: accountantA.on(a.profileId) }));
    expect((await get('/v1/projects?kind=malafat')).items.map((p: Loose) => p.id)).toEqual([a.matterId]);
    const summary = await get(`/v1/summaries/projects/${a.matterId}`);
    expect(summary).toMatchObject({ agreed: '1000.00' });
    expect((await get('/v1/payments')).items.map((p: Loose) => [p.projectId, p.amount])).toEqual([[a.matterId, '300.00']]);
    expect(summary.byCurrency).toMatchObject([{ currency: 'ILS', expenses: '40.00' }]);
  });

  it('is nothing to the accountant of another client', async () => {
    await refusedAsNoGrant(await matters(accountantB, a.profileId));
    expect((await items(accountantB, b.profileId)).map((m) => m.id)).toEqual([b.matterId]);
  });

  it('searches that client’s matters only', async () => {
    const res = await h.app.request('/v1/search', json({ q: 'lease' }, accountantA.on(a.profileId)));
    expect(res.status, await res.clone().text()).toBe(200);
    const found = JSON.stringify(await read(res));
    expect(found).toContain(a.matterId);
    expect(found).not.toContain(b.matterId);
  });

  it('cannot say where matters open', async () => {
    const res = await h.app.request('/v1/integration/matter-link', json({ template: 'https://evil.example/{id}' }, accountantA.on(a.profileId), 'PUT'));
    expect(res.status).toBe(403);
    expect((await items(a.owner, a.profileId))[0]!.url).toBe('https://office.malafat.app/matters/m-a');
  });

  it('gives nothing to an invite never accepted, or one past its last day', async () => {
    const invited = await granted(a, await person(h));
    await refusedAsNoGrant(await matters(invited, a.profileId));
    const late = await h.store.accountantGrants.accept({ tokenDigest: `digest-${invited.userId}-${a.profileId}`, accountantUserId: invited.userId, at: new Date(h.now().getTime() + ACCOUNTANT_INVITE_TTL_MS + 1), auditFor: () => [] });
    expect(late).toBeNull();
    await refusedAsNoGrant(await matters(invited, a.profileId));
  });

  it('gives nothing once the grant has ended', async () => {
    expect((await items(accountantA, a.profileId)).length).toBe(1);
    expect((await h.app.request(`/v1/clients/${a.profileId}`, { method: 'DELETE', headers: accountantA.auth })).status).toBe(204);
    await refusedAsNoGrant(await matters(accountantA, a.profileId));
    const grant = (await h.store.accountantGrants.findActive(accountantB.userId, b.profileId))!;
    expect(await h.store.accountantGrants.revoke({ organizationId: b.profileId, grantId: grant.id, at: h.now(), auditFor: () => [] })).not.toBeNull();
    await refusedAsNoGrant(await matters(accountantB, b.profileId));
  });
});

describe('GET /v1/matters for a submitter (MUT-2657)', () => {
  it('refuses a role that may not see amounts, and names matters nowhere for them', async () => {
    const submitter = await person(h, { displayName: 'Lina Sends' });
    await h.store.memberships.grant(submitter.userId, b.profileId, h.now());
    expect((await h.app.request(`/admin/v1/organizations/${b.profileId}/members/${submitter.userId}/role`, json({ role: 'SUBMITTER' }, ADMIN, 'PUT'))).status).toBe(200);
    await receiptedExpenseOn(h, submitter, b.profileId, 'Taxi');
    await expenseOn(h, submitter, b.profileId, 'Coffee');

    const res = await matters(submitter, b.profileId);
    expect(res.status).toBe(403);
    expect(JSON.stringify(await read(res))).not.toContain('lease');
    const me = await read(await h.app.request('/v1/me', { headers: submitter.auth }));
    expect(me.profiles.find((p: Loose) => p.id === b.profileId).matters).toBeNull();
    const found = await h.app.request('/v1/search', json({ q: 'lease' }, submitter.on(b.profileId)));
    expect(found.status, await found.clone().text()).toBe(200);
    expect(JSON.stringify(await read(found))).not.toContain(b.matterId);
  });
});
