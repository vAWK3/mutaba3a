import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { composeDocument } from '../issuing/compose.js';
import { IL_PACK } from '../jurisdictions/il/index.js';
import type { Organization } from '../repositories/ports.js';
import { accountantHarness, businessOf, DAY, expenseOn, idem, json, person, read, receiptOnExpense, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2546 (ADR-765): POST /v1/search, /v1/me/search and /v1/clients/search. Leaks first: a stranger, a submitter, an
 * accountant, a member who left, a locked profile, a Malafat firm. What matches is the store contract's.
 */
type H = AccountantHarness;
const harness = (over: Parameters<typeof accountantHarness>[0] = {}) => accountantHarness({ invoicingForAll: true, quotes: true, cheques: true, projectsV2: true, ...over });
const ALL = ['customers', 'suppliers', 'quotes', 'documents', 'expenses', 'bills', 'cheques', 'projects'];

const post = (h: H, path: string, headers: Record<string, string>, body: unknown) => h.app.request(path, json(body, headers));
const search = (h: H, who: Person, profileId: string, q: string, extra: object = {}) => post(h, '/v1/search', who.on(profileId), { q, ...extra });
const answer = async (res: Response): Promise<Loose> => {
  expect(res.status, await res.clone().text()).toBe(200);
  return read(res);
};
const kinds = async (h: H, who: Person, profileId: string, q = 'Gulf') => (await answer(await search(h, who, profileId, q))).groups.map((g: Loose) => g.kind);
const group = (body: Loose, kind: string): Loose => body.groups.find((g: Loose) => g.kind === kind);
const mine = async (h: H, who: Person, q = 'Gulf', extra: object = {}) => answer(await post(h, '/v1/me/search', who.auth, { q, ...extra }));
const profilesIn = (body: Loose) => [...new Set(body.groups.flatMap((g: Loose) => g.items.map((i: Loose) => i.profileName)))].sort();

/** One of everything, each named Gulf. */
async function book(h: H, owner: Person, profileId: string) {
  const { store } = h;
  const customer = await store.customers.create({ organizationId: profileId, name: 'Gulf Hotels', email: null, phone: '+972 54 123 4567', notes: 'SECRET' }, h.now());
  const issue = async (docType: 'QUOTE' | 'TAX_INVOICE') => {
    const made = await store.issuing.issue(
      {
        organizationId: profileId, docType, documentDate: '2026-11-01', currency: 'ILS',
        composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate: '2026-11-01', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Website', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 100_000n, discountMinor: 0n }] }),
        issuer: { legalName: 'Studio', vatId: '123456782', dealerType: 'COMPANY' }, customerId: customer.id, customer: { name: 'Gulf Hotels' }, language: 'en', style: 'PROFESSIONAL', ink: 'BLACK', notes: 'SECRET', dueDate: docType === 'QUOTE' ? null : '2026-12-01', originalId: null,
        payment: null, appliesToDocumentId: null, fromEntry: null, allocationNumber: null, titlePrefix: 'Document', coreVersion: '1.0.0', jurisdiction: 'IL', jurisdictionPackVersion: '1.0.0', createdByUserId: owner.userId, requestKey: randomUUID(), requestId: null,
      } as Loose,
      h.now(),
    );
    if (made.kind !== 'issued') throw new Error(made.kind);
    return made.document;
  };
  const [quote, invoice] = [await issue('QUOTE'), await issue('TAX_INVOICE')];
  await store.quoteDrafts.create({ id: randomUUID(), organizationId: profileId, customerId: customer.id, replacesQuoteId: null, currency: 'ILS', title: 'Gulf draft', grossMinor: 100n, validUntil: null, body: {}, createdByUserId: owner.userId, createdAt: h.now() });
  const vendor = (await store.vendors.resolve({ organizationId: profileId, name: 'Gulf Feed' }, h.now()))!;
  const bill = await post(h, '/v1/bills', { ...owner.on(profileId), ...idem() }, { vendor: 'Gulf Feed', currency: 'ILS', amount: '117.00', issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Feed' });
  expect(bill.status).toBe(201);
  const expense = await expenseOn(h, owner, profileId, 'Gulf fuel');
  await store.payments.create(
    { organizationId: profileId, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 1_000n, receivedOn: '2026-11-01', method: 'CHEQUE', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: owner.userId, origin: 'CAPTURE', captureSource: null, allocations: [], cheque: { number: '0001182', bankCode: '12', branch: '600', account: '1', maturityOn: '2026-12-01', drawerName: null, payeeName: null, imageFileId: null, readId: null, handedOn: '2026-11-01', recordedOn: '2026-11-01', bundleId: null } } as Loose,
    h.now(),
  );
  await store.projects.create({ organizationId: profileId, customerId: customer.id, name: 'Gulf website', currency: 'ILS' }, h.now());
  return { customer, quote, invoice, vendor, expense };
}

async function world(over: Parameters<typeof harness>[0] = {}) {
  const h = harness(over);
  const owner = await person(h, { displayName: 'Samer' });
  const profileId = await businessOf(h, owner, 'Rimal Studio');
  return { h, owner, profileId, made: await book(h, owner, profileId) };
}
async function member(h: H, profileId: string, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER') {
  const who = await person(h);
  await h.store.memberships.grant(who.userId, profileId, h.now());
  await reroleMember(h.store, who.userId, profileId, role);
  return who;
}
const orgsOf = (h: H) => (h.store as unknown as { orgs: Map<string, Organization> }).orgs;

describe('POST /v1/search: what each role finds (MUT-2546)', () => {
  it('an owner and a bookkeeper find every kind, drafts first among the quotes, with what is owed and to pay', async () => {
    const { h, owner, profileId, made } = await world();
    for (const who of [owner, await member(h, profileId, 'BOOKKEEPER')]) {
      const res = await search(h, who, profileId, 'Gulf');
      expect(res.headers.get('cache-control')).toBe('no-store');
      const body = await answer(res);
      expect(body.groups.map((g: Loose) => g.kind)).toEqual(ALL);
      expect(group(body, 'quotes').items.map((i: Loose) => [i.draft, i.number])).toEqual([[true, null], [false, 'QT-0001']]);
      expect(group(body, 'customers').items[0]).toMatchObject({ id: made.customer.id, profileId, profileName: 'Rimal Studio', name: 'Gulf Hotels', balances: [{ currency: 'ILS', amountMinor: '118000' }] });
      expect(group(body, 'suppliers').items[0]).toMatchObject({ id: made.vendor.id, balances: [{ currency: 'ILS', amountMinor: '11700' }] });
      expect(JSON.stringify(body)).not.toContain('SECRET');
    }
  });

  it('a submitter finds only the expenses they recorded', async () => {
    const { h, profileId } = await world();
    const submitter = await member(h, profileId, 'SUBMITTER');
    expect(await kinds(h, submitter, profileId)).toEqual([]);
    const own = await expenseOn(h, submitter, profileId, 'Gulf parking');
    const body = await answer(await search(h, submitter, profileId, 'Gulf'));
    expect(body.groups).toMatchObject([{ kind: 'expenses', items: [{ id: own }] }]);
    for (const kind of ALL.filter((k) => k !== 'expenses')) expect((await answer(await search(h, submitter, profileId, 'Gulf', { kind }))).groups).toEqual([]);
  });

  it('an accountant finds no draft, no expense without a receipt, and nothing once the access ends', async () => {
    const { h, owner, profileId, made } = await world();
    const accountant = await shared(h, owner, profileId);
    const body = await answer(await search(h, accountant, profileId, 'Gulf'));
    expect(body.groups.map((g: Loose) => g.kind)).toEqual(ALL.filter((k) => k !== 'expenses'));
    expect(group(body, 'quotes').items.map((i: Loose) => i.draft)).toEqual([false]);
    await receiptOnExpense(h, owner, profileId, made.expense);
    expect(await kinds(h, accountant, profileId)).toEqual(ALL);
    const grant = (await h.store.accountantGrants.findActive(accountant.userId, profileId))!;
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}`, { method: 'DELETE', headers: owner.auth })).status).toBeLessThan(300);
    expect((await search(h, accountant, profileId, 'Gulf')).status).toBe(404);
  });

  it('a supplier an accountant has no paper for is not theirs to find', async () => {
    const { h, owner, profileId } = await world();
    await h.store.vendors.resolve({ organizationId: profileId, name: 'Quiet Co' }, h.now());
    const accountant = await shared(h, owner, profileId);
    expect(await kinds(h, owner, profileId, 'Quiet')).toEqual(['suppliers']);
    expect(await kinds(h, accountant, profileId, 'Quiet')).toEqual([]);
  });

  it('a stranger and a member who left get 404; signed out, 401', async () => {
    const { h, profileId } = await world();
    const left = await member(h, profileId, 'BOOKKEEPER');
    expect(await kinds(h, left, profileId)).toEqual(ALL);
    (h.store as unknown as { members: Map<string, unknown> }).members.delete(`${left.userId}:${profileId}`);
    for (const who of [left, await person(h)]) {
      expect((await search(h, who, profileId, 'Gulf')).status).toBe(404);
      expect((await mine(h, who)).groups).toEqual([]);
    }
    for (const path of ['/v1/search', '/v1/me/search', '/v1/clients/search']) expect((await post(h, path, { 'x-mutaba3a-profile': profileId }, { q: 'Gulf' })).status).toBe(401);
  });

  it('a personal profile has its customers, expenses and projects', async () => {
    const h = harness();
    const p = await person(h);
    await h.store.customers.create({ organizationId: p.personalId, name: 'Gulf Hotels', email: null, phone: null, notes: null }, h.now());
    await expenseOn(h, p, p.personalId, 'Gulf fuel');
    await h.store.vendors.resolve({ organizationId: p.personalId, name: 'Gulf Feed' }, h.now());
    expect(await kinds(h, p, p.personalId)).toEqual(['customers', 'expenses']);
  });

  it('a feature that is off has no group', async () => {
    const off = await world({ quotes: false, cheques: false, projectsV2: false });
    expect(await kinds(off.h, off.owner, off.profileId)).toEqual(['customers', 'suppliers', 'documents', 'expenses', 'bills']);
    const none = await world({ invoicingForAll: false });
    expect(await kinds(none.h, none.owner, none.profileId)).toEqual(['customers', 'suppliers', 'expenses', 'bills', 'cheques', 'projects']);
  });

  it('a Malafat firm’s documents only with its issuing on, and by its own roles', async () => {
    for (const malafatFirmIssuing of [false, true]) {
      const { h, owner, profileId } = await world({ malafatFirmIssuing });
      const bookkeeper = await member(h, profileId, 'BOOKKEEPER');
      const submitter = await member(h, profileId, 'SUBMITTER');
      orgsOf(h).set(profileId, { ...orgsOf(h).get(profileId)!, memberSyncAt: h.now() });
      const papers = malafatFirmIssuing ? ['quotes', 'documents'] : [];
      for (const who of [owner, bookkeeper]) {
        const found = await kinds(h, who, profileId);
        expect(found.filter((k: string) => ['quotes', 'documents'].includes(k))).toEqual(papers);
        // What the list itself answers.
        expect((await h.app.request('/v1/issued-documents', { headers: who.on(profileId) })).status).toBe(malafatFirmIssuing ? 200 : 404);
        expect((await mine(h, who)).groups.map((g: Loose) => g.kind)).toEqual(found);
      }
      expect(await kinds(h, submitter, profileId)).toEqual([]);
    }
  });
});

describe('POST /v1/search: the question', () => {
  it('too little to look for answers nothing; an empty or endless one is refused', async () => {
    const { h, owner, profileId } = await world();
    for (const q of ['g', '1', '%%', '__']) expect((await answer(await search(h, owner, profileId, q))).groups).toEqual([]);
    for (const q of ['', '   ', 'x'.repeat(81)]) expect((await search(h, owner, profileId, q)).status).toBe(422);
    expect((await search(h, owner, profileId, 'Gulf', { kind: 'notes' })).status).toBe(422);
  });

  it('five of a kind, `more`, and the one kind longer', async () => {
    const { h, owner, profileId } = await world();
    for (let i = 0; i < 6; i++) await h.store.customers.create({ organizationId: profileId, name: `Gulf ${i}`, email: null, phone: null, notes: null }, h.now());
    const body = await answer(await search(h, owner, profileId, 'Gulf'));
    expect([group(body, 'customers').items.length, group(body, 'customers').more, group(body, 'bills').more]).toEqual([5, true, false]);
    expect((await answer(await search(h, owner, profileId, 'Gulf', { kind: 'customers' }))).groups).toMatchObject([{ kind: 'customers', more: false, items: { length: 7 } }]);
  });

  it('120 a minute for one person, the three routes together', async () => {
    const { h, owner, profileId } = await world();
    for (let i = 0; i < 118; i++) await answer(await search(h, owner, profileId, 'none such'));
    await mine(h, owner, 'none such');
    await answer(await post(h, '/v1/clients/search', owner.auth, { q: 'none such' }));
    const refused = await search(h, owner, profileId, 'none such');
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('what is typed is in no log line', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'trace' }, new Writable({ write: (chunk, _enc, done) => (lines.push(String(chunk)), done()) }));
    const { h, owner, profileId } = await world({ logger });
    lines.length = 0;
    await answer(await search(h, owner, profileId, 'Hidden Person 0541234567'));
    await mine(h, owner, 'Hidden Person 0541234567');
    expect((await search(h, owner, profileId, `Hidden Person ${'x'.repeat(90)}`)).status).toBe(422);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('')).not.toMatch(/Hidden|0541234567/);
  });
});

describe('POST /v1/me/search: every business of the person', () => {
  it('names each match’s business, by the role there; never a personal profile, a client’s or a stranger’s', async () => {
    const { h, owner, profileId } = await world();
    const second = await businessOf(h, owner, 'Olive Press');
    await book(h, owner, second);
    await expenseOn(h, owner, owner.personalId, 'Gulf private');
    const stranger = await person(h);
    await book(h, stranger, await businessOf(h, stranger, 'Not Yours'));
    expect(profilesIn(await mine(h, owner))).toEqual(['Olive Press', 'Rimal Studio']);

    // Owns one, submits in another, keeps the books of a third as their accountant.
    const mixed = await person(h);
    const own = await businessOf(h, mixed, 'Mixed Own');
    await h.store.customers.create({ organizationId: own, name: 'Gulf Hotels', email: null, phone: null, notes: null }, h.now());
    await h.store.memberships.grant(mixed.userId, profileId, h.now());
    await reroleMember(h.store, mixed.userId, profileId, 'SUBMITTER');
    await shared(h, owner, second, mixed);
    const body = await mine(h, mixed);
    expect(body.groups.map((g: Loose) => [g.kind, g.items.map((i: Loose) => i.profileName)])).toEqual([['customers', ['Mixed Own']]]);
    const theirs = await expenseOn(h, mixed, profileId, 'Gulf parking');
    expect(group(await mine(h, mixed), 'expenses').items.map((i: Loose) => i.id)).toEqual([theirs]);
  });

  it('the request cannot name a profile', async () => {
    const { h, profileId } = await world();
    const stranger = await person(h);
    const res = await post(h, '/v1/me/search', stranger.on(profileId), { q: 'Gulf', profileIds: [profileId], organizationIds: [profileId] });
    expect((await answer(res)).groups).toEqual([]);
  });

  it('a locked business is left out, and refuses its own search; a read-only one answers both', async () => {
    const open = await world();
    const { owner, profileId } = open;
    const accountant = await shared(open.h, owner, profileId);
    const h = harness({ store: open.h.store, billingGate: true });
    const at = (days: number) => h.store.billing.setTrialStart(owner.userId, new Date(h.now().getTime() - days * DAY));
    await at(36);
    expect((await h.app.request('/v1/customers', json({ name: 'New' }, { ...owner.on(profileId), ...idem() }))).status).toBe(402);
    expect(await kinds(h, owner, profileId)).toEqual(ALL);
    expect(profilesIn(await mine(h, owner))).toEqual(['Rimal Studio']);
    await at(47);
    expect((await search(h, owner, profileId, 'Gulf')).status).toBe(402);
    expect((await mine(h, owner)).groups).toEqual([]);
    // As their other reads: an accountant keeps reading what they were given.
    expect((await search(h, accountant, profileId, 'Gulf')).status).toBe(200);
  });
});

describe('POST /v1/clients/search: an accountant’s clients', () => {
  const desk = async (h: H, who: Person, q: string) => answer(await post(h, '/v1/clients/search', who.auth, { q }));

  it('finds a client by name or owner and their documents, each with whose it is', async () => {
    const { h, owner, profileId, made } = await world();
    const accountant = await shared(h, owner, profileId);
    expect((await desk(h, accountant, 'rimal')).clients).toEqual([{ profileId, name: 'Rimal Studio', ownerName: 'Samer' }]);
    expect((await desk(h, accountant, 'samer')).clients).toHaveLength(1);
    const body = await desk(h, accountant, 'gulf');
    expect(body.documents.map((d: Loose) => [d.profileName, d.name])).toEqual([['Rimal Studio', 'Gulf Hotels'], ['Rimal Studio', 'Gulf Hotels']]);
    expect(body.documents.map((d: Loose) => d.id)).toContain(made.invoice.id);
  });

  it('nothing for an owner, a stranger, or once the access ends; 404 while accountant access is off', async () => {
    const { h, owner, profileId } = await world();
    const accountant = await shared(h, owner, profileId);
    const none = { clients: [], documents: [], more: { clients: false, documents: false } };
    for (const who of [owner, await person(h)]) for (const q of ['rimal', 'gulf']) expect(await desk(h, who, q)).toEqual(none);
    expect((await h.app.request(`/v1/clients/${profileId}`, { method: 'DELETE', headers: accountant.auth })).status).toBeLessThan(300);
    for (const q of ['rimal', 'gulf']) expect(await desk(h, accountant, q)).toEqual(none);
    const off = harness({ accountantAccess: false });
    expect((await post(off, '/v1/clients/search', (await person(off)).auth, { q: 'rimal' })).status).toBe(404);
  });
});
