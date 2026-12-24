import { describe, expect, it, vi } from 'vitest';
import type * as AccountantPlan from '../billing/accountant-plan.js';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { composeDocument } from '../issuing/compose.js';
import { IL_PACK } from '../jurisdictions/il/index.js';
import type { AppDependencies } from '../app.js';

/**
 * MUT-1837: GET /v1/clients/documents, an accountant's search over their client books' issued documents. Leaks first:
 * another accountant, an ended grant, a plan-locked book, unassigned office staff, a profile that has no documents page.
 */
const capped = vi.hoisted(() => ({ clients: null as number | null }));
vi.mock('../billing/accountant-plan.js', async (original) => {
  const real = await original<typeof AccountantPlan>();
  return { ...real, clientCapOf: (...args: Parameters<typeof real.clientCapOf>) => capped.clients ?? real.clientCapOf(...args) };
});
type H = AccountantHarness;
const harness = (over: Partial<AppDependencies> = {}) => accountantHarness({ accountantOffice: true, invoicingForAll: true, ...over });
let key = 0;

/** A document straight in the store, so the number and the totals are the test's. `amount` is its net in agorot. */
async function issued(h: H, organizationId: string, userId: string, over: { customer?: string; amount?: bigint; documentDate?: string; docType?: 'RECEIPT' | 'TAX_INVOICE' | 'PAYMENT_REQUEST'; at?: Date } = {}) {
  const docType = over.docType ?? 'TAX_INVOICE';
  const documentDate = over.documentDate ?? '2026-11-01';
  const name = over.customer ?? 'Acme Digital';
  const customer = await h.store.customers.create({ organizationId, name, email: null, phone: null, notes: null }, h.now());
  const result = await h.store.issuing.issue(
    {
      organizationId, docType, documentDate, currency: 'ILS',
      composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate, dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Work', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: over.amount ?? 100_000n, discountMinor: 0n }] }),
      issuer: { legalName: 'Studio', vatId: '123456782', dealerType: 'COMPANY' }, customerId: customer.id, customer: { name }, language: 'en', style: 'PROFESSIONAL', ink: 'BLACK', notes: null, dueDate: '2026-12-01', originalId: null,
      payment: null, appliesToDocumentId: null, fromEntry: null, allocationNumber: null, titlePrefix: 'Document', coreVersion: '1.0.0', jurisdiction: 'IL', jurisdictionPackVersion: '1.0.0', createdByUserId: userId, requestKey: `search-${++key}`, requestId: null,
    } as Loose,
    over.at ?? h.now(),
  );
  if (result.kind !== 'issued') throw new Error(result.kind);
  return result.document;
}

const search = (h: H, p: Pick<Person, 'auth'>, q: string, extra = '') => h.app.request(`/v1/clients/documents?q=${encodeURIComponent(q)}${extra}`, { headers: p.auth });
const found = async (h: H, p: Pick<Person, 'auth'>, q: string, extra = ''): Promise<Loose> => {
  const res = await search(h, p, q, extra);
  expect(res.status).toBe(200);
  return read(res);
};
const ids = async (h: H, p: Pick<Person, 'auth'>, q: string, extra = ''): Promise<string[]> => (await found(h, p, q, extra)).items.map((i: Loose) => i.documentId);

/** An owner with a business shared with an accountant, and one document there. */
async function client(h: H, accountant?: Person, over: Parameters<typeof issued>[3] = {}, name = 'Haddad Studio') {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, name);
  const acc = await shared(h, owner, profileId, accountant);
  return { owner, profileId, accountant: acc, document: await issued(h, profileId, owner.userId, over) };
}
/** Ends this accountant's own grant (a pending invite may stand beside it), and checks that it is gone. */
const revoke = async (h: H, owner: Person, profileId: string, accountant: Person) => {
  const grant = (await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }))).items.find((g: Loose) => g.email === accountant.email);
  expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}`, { method: 'DELETE', headers: owner.auth })).status).toBeLessThan(300);
  expect(await h.store.accountantGrants.findActive(accountant.userId, profileId)).toBeNull();
};
const officeOf = async (h: H, p: Person) => (await read(await h.app.request('/v1/accountant-office', json({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, p.auth, 'PUT')))).office.profileId as string;
const member = async (h: H, officeId: string, role: 'BOOKKEEPER' | 'SUBMITTER') => {
  const p = await person(h);
  await h.store.memberships.grant(p.userId, officeId, h.now());
  await h.store.memberships.setRole({ organizationId: officeId, userId: p.userId, role, at: h.now(), audit: { organizationId: officeId, actorType: 'ADMIN', actorId: null, requestId: null, action: 'membership.role_changed', entityType: 'User', entityId: p.userId, metadata: {} } });
  expect((await h.store.memberships.listByOrganization(officeId)).find((m) => m.userId === p.userId)?.role).toBe(role);
  return p;
};

describe('GET /v1/clients/documents: who sees what (MUT-1837)', () => {
  it('two accountants with the same document number never see each other’s; an owner and a stranger see none', async () => {
    const h = harness();
    const a = await client(h);
    const b = await client(h);
    expect(a.document.number).toBe(b.document.number);
    for (const q of ['Acme', '1180.00']) {
      expect(await ids(h, a.accountant, q)).toEqual([a.document.id]);
      expect(await ids(h, b.accountant, q)).toEqual([b.document.id]);
      expect(await ids(h, a.owner, q)).toEqual([]);
      expect(await ids(h, await person(h), q)).toEqual([]);
    }
  });

  it('a pending invite shows nothing; a grant ended between two calls is gone at once; so is one the accountant left', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h);
    const invited = await person(h);
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants`, json({ email: invited.email }, owner.auth))).status).toBe(201);
    expect(await ids(h, invited, 'Acme')).toEqual([]);
    expect(await ids(h, accountant, 'Acme')).toHaveLength(1);
    await revoke(h, owner, profileId, accountant);
    expect(await ids(h, accountant, 'Acme')).toEqual([]);

    const left = await client(h);
    expect((await h.app.request(`/v1/clients/${left.profileId}`, { method: 'DELETE', headers: left.accountant.auth })).status).toBeLessThan(300);
    expect(await ids(h, left.accountant, 'Acme')).toEqual([]);
  });

  it('an owner closing their account takes the client out', async () => {
    const h = harness();
    const { owner, accountant } = await client(h);
    expect(await ids(h, accountant, 'Acme')).toHaveLength(1);
    expect((await h.app.request('/v1/me/closure', json({ password: owner.password }, owner.auth))).status).toBe(200);
    expect(await ids(h, accountant, 'Acme')).toEqual([]);
  });

  it('a book past the accountant’s plan is left out', async () => {
    // MUT-1724 retired the cap (nothing is past it today); `needsPlan` stays in the desk's rows, so a cap is forced once both have shared.
    const h = harness({ accountantPlan: { on: true, freeClients: 1, maxClients: 100 } });
    const first = await client(h);
    h.setNow(new Date(h.now().getTime() + 60_000));
    await client(h, first.accountant);
    capped.clients = 1;
    const rows = (await read(await h.app.request('/v1/clients', { headers: first.accountant.auth }))).items as Loose[];
    const readable = rows.filter((r) => !r.needsPlan).map((r) => r.profileId);
    expect(readable).toHaveLength(1);
    expect((await found(h, first.accountant, 'Acme')).items.map((i: Loose) => i.profileId)).toEqual(readable);
    capped.clients = null;
    expect(await ids(h, first.accountant, 'Acme')).toHaveLength(2);
  });

  it('office staff see only the clients they manage, all with "all clients"; a Submitter and someone who left see none', async () => {
    const h = harness();
    const one = await client(h);
    const two = await client(h, one.accountant);
    const officeId = await officeOf(h, one.accountant);
    await h.store.features.grant({ userId: one.accountant.userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
    const staff = await member(h, officeId, 'BOOKKEEPER');
    const submitter = await member(h, officeId, 'SUBMITTER');
    expect((await ids(h, one.accountant, 'Acme')).sort()).toEqual([one.document.id, two.document.id].sort());
    expect(await ids(h, staff, 'Acme')).toEqual([]);
    expect(await ids(h, submitter, 'Acme')).toEqual([]);

    const manage = (profileId: string, managerUserId: string) => h.app.request(`/v1/clients/${profileId}/manager`, json({ managerUserId }, one.accountant.auth, 'PUT'));
    expect((await manage(one.profileId, staff.userId)).status).toBeLessThan(300);
    expect(await ids(h, staff, 'Acme')).toEqual([one.document.id]);
    // The partner's My clients switch: only the ones they manage.
    expect(await ids(h, one.accountant, 'Acme', '&mine=true')).not.toContain(one.document.id);
    // Moved to another manager.
    expect((await manage(one.profileId, one.accountant.userId)).status).toBeLessThan(300);
    expect(await ids(h, staff, 'Acme')).toEqual([]);
    expect(await ids(h, one.accountant, 'Acme', '&mine=true')).toContain(one.document.id);

    vi.spyOn(h.store.clientRecords, 'allClientsOf').mockImplementation(async (_office, userId) => userId === staff.userId);
    expect(await ids(h, staff, 'Acme')).toHaveLength(2);
    await h.store.memberships.revoke(staff.userId, officeId);
    expect(await ids(h, staff, 'Acme')).toEqual([]);
  });

  it('a profile with no documents page is left out: Personal, invoicing off, a Malafat firm while its flag is off', async () => {
    const h = harness();
    const owner = await person(h);
    const accountant = await shared(h, owner, owner.personalId);
    await issued(h, owner.personalId, owner.userId);
    expect(await ids(h, accountant, 'Acme')).toEqual([]);

    const off = harness({ invoicingForAll: false });
    const c = await client(off);
    expect(await ids(off, c.accountant, 'Acme')).toEqual([]);
    await off.store.features.grant({ userId: c.owner.userId, feature: 'invoicing', grantedBy: 'test', at: off.now(), audit: [] });
    expect(await ids(off, c.accountant, 'Acme')).toEqual([c.document.id]);

    for (const malafatFirmIssuing of [false, true]) {
      const m = harness({ malafatFirmIssuing });
      const firm = await client(m);
      await m.store.integrations.connect({ organizationId: firm.profileId, provider: 'MALAFAT', externalTenantId: `tenant-${malafatFirmIssuing}`, at: m.now() } as Loose);
      expect(await ids(m, firm.accountant, 'Acme')).toEqual(malafatFirmIssuing ? [firm.document.id] : []);
      // The same answer as the profile's own list.
      expect((await m.app.request('/v1/issued-documents', { headers: firm.accountant.on(firm.profileId) })).status).toBe(malafatFirmIssuing ? 200 : 404);
    }
  });

  it('404 with accountant access off; refuses no session and an API key; never cached', async () => {
    const off = harness({ accountantAccess: false });
    expect((await search(off, await person(off, { sharing: false }), 'Acme')).status).toBe(404);
    const h = harness();
    expect((await h.app.request('/v1/clients/documents?q=Acme')).status).toBe(401);
    expect((await search(h, { auth: { authorization: 'Bearer mut_test_not_a_key' } }, 'Acme')).status).toBe(401);
    const { accountant } = await client(h);
    expect((await search(h, accountant, 'Acme')).headers.get('cache-control')).toContain('no-store');
  });

  it('429 past 120 a minute per person', async () => {
    const h = harness();
    const { accountant } = await client(h);
    const statuses: number[] = [];
    for (let i = 0; i < 121; i++) statuses.push((await search(h, accountant, 'zzz')).status);
    expect(statuses.slice(0, 120).every((s) => s === 200)).toBe(true);
    expect(statuses[120]).toBe(429);
  });
});

describe('GET /v1/clients/documents: what it finds', () => {
  it('a row names the client, the document, its money with its currency, and its state as the profile’s list has it', async () => {
    const h = harness();
    const { owner, profileId, accountant, document } = await client(h);
    const { items, more } = await found(h, accountant, 'acme');
    expect(more).toBe(false);
    expect(items).toEqual([{ profileId, clientName: 'Haddad Studio', documentId: document.id, docType: 'TAX_INVOICE', number: 1, displayNumber: '1', documentDate: '2026-11-01', customerName: 'Acme Digital', total: '1180.00', currency: 'ILS', state: 'OPEN', dueDate: '2026-12-01', matched: 'customer' }]);
    const [listed] = (await read(await h.app.request('/v1/issued-documents', { headers: owner.on(profileId) }))).items;
    expect([listed.settlement, listed.dueDate]).toEqual([items[0].state, items[0].dueDate]);
  });

  it('nothing is read below the minimum: one digit, two letters, spaces', async () => {
    const h = harness();
    const { accountant } = await client(h);
    const across = vi.spyOn(h.store.issuing, 'searchAcross');
    const grants = vi.spyOn(h.store.accountantGrants, 'listForAccountant');
    for (const q of ['1', 'Ac', '%', ' 7 ', '٧']) expect(await found(h, accountant, q)).toEqual({ items: [], more: false });
    expect(across).not.toHaveBeenCalled();
    expect(grants).not.toHaveBeenCalled();
    expect((await search(h, accountant, '   ')).status).toBe(422);
    expect((await search(h, accountant, 'a'.repeat(81))).status).toBe(422);
    // No readable client: no query either.
    expect(await ids(h, await person(h), 'Acme')).toEqual([]);
    expect(across).not.toHaveBeenCalled();
  });

  it('the cap: newest first across clients, `more` when it cut the list', async () => {
    const h = harness();
    const one = await client(h, undefined, { documentDate: '2026-11-01' });
    const two = await client(h, one.accountant, { documentDate: '2026-11-03' });
    const third = await issued(h, one.profileId, one.owner.userId, { documentDate: '2026-11-02' });
    const all = await found(h, one.accountant, 'Acme');
    expect(all.items.map((i: Loose) => i.documentId)).toEqual([two.document.id, third.id, one.document.id]);
    expect(all.more).toBe(false);
    const capped = await found(h, one.accountant, 'Acme', '&limit=2');
    expect(capped.items.map((i: Loose) => i.documentId)).toEqual([two.document.id, third.id]);
    expect(capped.more).toBe(true);
    expect((await search(h, one.accountant, 'Acme', '&limit=21')).status).toBe(422);
  });
});
