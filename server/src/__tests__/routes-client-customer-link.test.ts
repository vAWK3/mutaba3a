import { describe, expect, it } from 'vitest';
import type { LinkHow } from '../client-records/customer-link.js';
import { deskKey } from '../client-records/records.js';
import { profileIdVault } from '../pii/sealed-id.js';
import type { TaxIdentityWrite } from '../tax-identity/records.js';
import { accountantHarness, businessOf, idem, inviteAccountant, inviteTokenFor, acceptInvite, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1726 (epic MUT-1368, ADR-512, design §17.1–17.2): each office client book is billed as one customer on the
 * office's books. Linked by itself at office set-up (the backfill) and at accept: by registration number, else the legal
 * name, else a new BUSINESS customer; by hand with PUT /v1/clients/{id}/customer-link. Desk rows carry the customer and
 * the office's balance with it; office customer reads name the client book.
 */
type H = AccountantHarness;
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
// Valid Israeli numbers (check digit): a company number and two ID numbers.
const COMPANY = '515555555';
const ID_NUMBER = '000000018';

function harness(on = true) {
  const events: LinkHow[] = [];
  const h = accountantHarness({ accountantOffice: on, clientIdentity: { vault: VAULT }, clientLinkEvents: { linked: (e) => void events.push(e.how) } });
  return Object.assign(h, { events });
}

async function identity(h: H, profileId: string, values: Partial<TaxIdentityWrite> & { idNumber?: string }): Promise<void> {
  const { idNumber, ...plain } = values;
  const write: TaxIdentityWrite = {
    legalName: null, tradeName: null, businessType: 'COMPANY', incomeTaxTrack: 'COMPANY', activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null,
    fieldChanges: {}, answered: null, ...plain,
    ...(idNumber ? { sealed: VAULT.columns({ type: 'IL_ID', value: idNumber }) } : {}),
  };
  const current = await h.store.taxIdentities.get(profileId);
  const result = await h.store.taxIdentities.put(profileId, write, current?.version ?? null, h.now());
  expect(['created', 'updated']).toContain(result.kind);
}

const setUp = async (h: H, p: Person, body: unknown) => {
  const res = await h.app.request('/v1/accountant-office', json(body, p.auth, 'PUT'));
  expect(res.status).toBe(200);
  return (await read(res)).office.profileId as string;
};
const newOffice = (h: H, p: Person) => setUp(h, p, { name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
const customerOn = async (h: H, p: Person, officeId: string, body: Record<string, unknown>) => {
  const res = await h.app.request('/v1/customers', json(body, { ...p.on(officeId), ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
};
const linkOf = async (h: H, accountant: Person, officeId: string, profileId: string) => (await h.store.clientRecords.get(deskKey(accountant.userId, officeId, true), profileId))?.customerId ?? null;
const relink = (h: H, p: Person, profileId: string, customerId: string | null) => h.app.request(`/v1/clients/${profileId}/customer-link`, json({ customerId }, p.auth, 'PUT'));
const deskRow = async (h: H, p: Person, profileId: string) => ((await read(await h.app.request('/v1/clients', { headers: p.auth }))).items as Array<Record<string, unknown>>).find((r) => r.profileId === profileId)!;

/** A client book shared with an accountant who already has an office (so the accept links it). */
async function clientOfOffice(h: H, name = 'Haddad Studio') {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, name);
  return { owner, profileId };
}

async function accept(h: H, owner: Person, profileId: string, accountant: Person): Promise<void> {
  expect((await inviteAccountant(h, owner, profileId, accountant.email)).status).toBe(201);
  expect((await acceptInvite(h, accountant, inviteTokenFor(h, accountant.email))).status).toBe(200);
}

describe('linked at office set-up (the backfill)', () => {
  it('matches an office customer by the company number; repeating set-up changes nothing', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    await identity(h, profileId, { legalName: 'Haddad Ltd', companyNumber: COMPANY });
    const accountant = await shared(h, owner, profileId);
    const officeId = await businessOf(h, accountant, 'Dar Accounting');
    const customerId = await customerOn(h, accountant, officeId, { name: 'Another name', taxId: COMPANY, kind: 'BUSINESS' });
    await setUp(h, accountant, { profileId: officeId });
    expect(await linkOf(h, accountant, officeId, profileId)).toBe(customerId);
    await setUp(h, accountant, { profileId: officeId });
    expect(h.events).toEqual(['matched']);
  });

  it('matches by the ID number, opened only to compare', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    await identity(h, profileId, { businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', legalName: 'Samer Haddad', idNumber: ID_NUMBER });
    const accountant = await shared(h, owner, profileId);
    const officeId = await businessOf(h, accountant, 'Dar Accounting');
    const customerId = await customerOn(h, accountant, officeId, { name: 'S. Haddad', taxId: ID_NUMBER });
    await setUp(h, accountant, { profileId: officeId });
    expect(await linkOf(h, accountant, officeId, profileId)).toBe(customerId);
  });

  it('else matches the exact legal name; else creates a BUSINESS customer from the tax identity', async () => {
    const h = harness();
    const owner = await person(h);
    const named = await businessOf(h, owner, 'Studio A');
    await identity(h, named, { legalName: 'Haddad Ltd' });
    const fresh = await businessOf(h, owner, 'Studio B');
    await identity(h, fresh, { legalName: 'Khoury Ltd', companyNumber: COMPANY });
    const accountant = await shared(h, owner, named);
    await shared(h, owner, fresh, accountant);
    const officeId = await businessOf(h, accountant, 'Dar Accounting');
    const byName = await customerOn(h, accountant, officeId, { name: 'Haddad Ltd' });
    await setUp(h, accountant, { profileId: officeId });
    expect(await linkOf(h, accountant, officeId, named)).toBe(byName);
    const createdId = await linkOf(h, accountant, officeId, fresh);
    const created = await h.store.customers.getById(officeId, createdId!);
    expect(created).toMatchObject({ name: 'Khoury Ltd', taxId: COMPANY, kind: 'BUSINESS', organizationId: officeId });
    expect([...h.events].sort()).toEqual(['created', 'matched']);
  });

  it('never takes a customer already billed for another client of the office', async () => {
    const h = harness();
    const owner = await person(h);
    const first = await businessOf(h, owner, 'Same Name');
    const second = await businessOf(h, owner, 'Same Name');
    const accountant = await shared(h, owner, first);
    await shared(h, owner, second, accountant);
    const officeId = await businessOf(h, accountant, 'Dar Accounting');
    const existing = await customerOn(h, accountant, officeId, { name: 'Same Name' });
    await setUp(h, accountant, { profileId: officeId });
    const links = [await linkOf(h, accountant, officeId, first), await linkOf(h, accountant, officeId, second)];
    expect(links).toContain(existing);
    expect(new Set(links).size).toBe(2);
  });
});

describe('linked at accept', () => {
  it('a client the office takes on is linked; one taken on without an office is not', async () => {
    const h = harness();
    const accountant = await person(h, { displayName: 'Hadi Accountant' });
    const loose = await clientOfOffice(h, 'Before Office');
    await accept(h, loose.owner, loose.profileId, accountant);
    expect(h.events).toEqual([]);
    const officeId = await newOffice(h, accountant);
    expect(await linkOf(h, accountant, officeId, loose.profileId)).not.toBeNull();
    const later = await clientOfOffice(h, 'After Office');
    await accept(h, later.owner, later.profileId, accountant);
    const customerId = await linkOf(h, accountant, officeId, later.profileId);
    expect((await h.store.customers.getById(officeId, customerId!))?.name).toBe('After Office');
    expect(h.events).toEqual(['created', 'created']);
  });

  it('with ACCOUNTANT_OFFICE off nothing is linked', async () => {
    const h = harness(false);
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const accountant = await shared(h, owner, profileId);
    expect(h.events).toEqual([]);
    expect(await h.store.clientRecords.get(deskKey(accountant.userId, null, false), profileId)).toBeNull();
  });
});

describe('PUT /v1/clients/{id}/customer-link', () => {
  async function linkedOffice(h: H) {
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const accountant = await shared(h, owner, profileId);
    const officeId = await newOffice(h, accountant);
    return { owner, profileId, accountant, officeId, auto: (await linkOf(h, accountant, officeId, profileId))! };
  }

  it('relinks to another office customer and unlinks; the customer stays, and nothing links it again', async () => {
    const h = harness();
    const { profileId, accountant, officeId, auto } = await linkedOffice(h);
    const other = await customerOn(h, accountant, officeId, { name: 'Haddad (billing)' });
    const res = await relink(h, accountant, profileId, other);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ profileId, customerId: other });
    expect((await relink(h, accountant, profileId, null)).status).toBe(200);
    expect(await linkOf(h, accountant, officeId, profileId)).toBeNull();
    expect((await h.store.customers.getById(officeId, other))?.status).toBe('ACTIVE');
    expect((await h.store.customers.getById(officeId, auto))?.status).toBe('ACTIVE');
    await setUp(h, accountant, { profileId: officeId });
    expect(await linkOf(h, accountant, officeId, profileId)).toBeNull();
    expect(h.events).toEqual(['created', 'manual']);
    const audit = (await h.store.audit.listByOrganization(officeId, 200)).filter((e) => e.action === 'office.client_customer_linked');
    expect(audit.map((e) => e.metadata?.how)).toEqual(expect.arrayContaining(['created', 'manual']));
  });

  it('refuses another profile’s customer (422) and one billed for another client (409 CUSTOMER_LINKED)', async () => {
    const h = harness();
    const { owner, profileId, accountant, officeId } = await linkedOffice(h);
    const secondId = await businessOf(h, owner, 'Second Studio');
    await shared(h, owner, secondId, accountant);
    const secondCustomer = (await linkOf(h, accountant, officeId, secondId))!;
    const elsewhere = await customerOn(h, accountant, accountant.personalId, { name: 'Not the office’s' });
    const wrong = await relink(h, accountant, profileId, elsewhere);
    expect(wrong.status).toBe(422);
    expect((await read(wrong)).error.details.reason).toBe('CUSTOMER_NOT_FOUND');
    const taken = await relink(h, accountant, profileId, secondCustomer);
    expect(taken.status).toBe(409);
    expect((await read(taken)).error.details).toMatchObject({ reason: 'CUSTOMER_LINKED', heldBy: secondId });
  });

  it('is 404 for a stranger, a client not the office’s, and with ACCOUNTANT_OFFICE off', async () => {
    const h = harness();
    const { profileId } = await linkedOffice(h);
    const stranger = await person(h);
    expect((await relink(h, stranger, profileId, null)).status).toBe(404);
    const off = accountantHarness({ accountantOffice: false, store: h.store });
    expect((await relink(off, stranger, profileId, null)).status).toBe(404);
  });
});

describe('what reads show', () => {
  it('desk rows carry the customer and the office’s balance with it, per currency', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const accountant = await shared(h, owner, profileId);
    const officeId = await newOffice(h, accountant);
    const customerId = (await linkOf(h, accountant, officeId, profileId))!;
    expect(await deskRow(h, accountant, profileId)).toMatchObject({ customerId, officeOwed: [] });
    const owed = await h.app.request('/v1/income', json({ kind: 'owed', amount: '1500.00', currency: 'ILS', occurredOn: '2026-11-01', customerId }, { ...accountant.on(officeId), ...idem() }));
    expect(owed.status).toBe(201);
    expect((await deskRow(h, accountant, profileId)).officeOwed).toEqual([{ currency: 'ILS', balance: '1500.00' }]);
    await relink(h, accountant, profileId, null);
    expect(await deskRow(h, accountant, profileId)).toMatchObject({ customerId: null, officeOwed: null });
  });

  it('the office customer names its client book; the client’s own reads and the flag off show none', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const accountant = await shared(h, owner, profileId);
    const officeId = await newOffice(h, accountant);
    const customerId = (await linkOf(h, accountant, officeId, profileId))!;
    const one = await read(await h.app.request(`/v1/customers/${customerId}`, { headers: accountant.on(officeId) }));
    expect(one.clientBook).toEqual({ profileId });
    const list = await read(await h.app.request('/v1/customers', { headers: accountant.on(officeId) }));
    expect(list.items.find((c: { id: string }) => c.id === customerId).clientBook).toEqual({ profileId });
    const off = accountantHarness({ accountantOffice: false, store: h.store });
    expect('clientBook' in (await read(await off.app.request(`/v1/customers/${customerId}`, { headers: accountant.on(officeId) })))).toBe(false);
  });
});
