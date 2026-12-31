import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Finding } from '../books-check/types.js';
import { registerPackForTests } from '../jurisdictions/index.js';
import { IL_PACK } from '../jurisdictions/il/index.js';
import { accountantHarness, businessOf, DAY, idem, json, person, read, receiptOnExpense, setIssuesElsewhere, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2767: Waiting for you's sections whose rows are marked together: one section read whole with the ones older than a
 * year apart, Without receipt on chosen expenses, the country's say on Not for invoice, and a number that counts each
 * thing once. The clock is 2026-11-06.
 */
const WAIVE = '/v1/expenses/needs-receipt/waive';
const UNWAIVE = '/v1/expenses/needs-receipt/unwaive';
const NOT_FOR_INVOICE = '/v1/documents-due/not-for-invoice';

async function setup(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ invoicingForAll: true, reviewInbox: true, booksCheck: { fx: null }, ...over });
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  const on = owner.on(profileId);
  const post = (path: string, body: unknown, headers: Record<string, string> = on) => h.app.request(path, json(body, { ...headers, ...idem() }));
  const get = async (path: string, headers: Record<string, string> = on) => read(await h.app.request(path, { headers }));
  const expense = async (over: Record<string, unknown> = {}, headers: Record<string, string> = on) => {
    const res = await post('/v1/expenses', { occurredOn: '2026-11-03', amount: '10.00', currency: 'ILS', title: 'Paper', ...over }, headers);
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)).id as string;
  };
  const client = (await read(await post('/v1/customers', { name: 'Amal' }))).id as string;
  const received = async (occurredOn = '2026-11-01') => (await read(await post('/v1/income', { kind: 'received', amount: '500.00', currency: 'ILS', occurredOn, customerId: client }))).id as string;
  const marked = async (id: string) => (await h.store.expenses.getById(profileId, id))!.receiptWaived === true;
  return { h, owner, profileId, on, post, get, expense, received, marked, client };
}
const ids = (rows: Loose[]) => rows.map((i) => i.opens.id as string);
const count = (body: Loose, source: string): number => body.groups.find((g: Loose) => g.source === source)?.count ?? 0;

async function member(h: AccountantHarness, profileId: string, role: 'BOOKKEEPER' | 'SUBMITTER'): Promise<Person> {
  const who = await person(h);
  await h.store.memberships.grant(who.userId, profileId, h.now());
  await reroleMember(h.store, who.userId, profileId, role);
  return who;
}

describe('POST /v1/expenses/needs-receipt/waive', () => {
  it('marks the chosen ones, answers them, lists them under Without receipt, and the undo brings them back', async () => {
    const { h, profileId, post, get, expense, marked } = await setup();
    const [a, b, c] = [await expense(), await expense(), await expense()];
    const res = await post(WAIVE, { ids: [a, b] });
    expect(res.status).toBe(200);
    const done = (await read(res)).ids as string[];
    expect([...done].sort()).toEqual([a, b].sort());
    expect(ids((await get('/v1/waiting/needs_receipt')).items)).toEqual([c]);
    expect(((await get('/v1/expenses/without-receipt')).items as Loose[]).map((e) => e.id).sort()).toEqual([a, b].sort());
    // A repeat changes nothing and has nothing to undo.
    expect((await read(await post(WAIVE, { ids: [a, b] }))).ids).toEqual([]);
    expect(((await read(await post(UNWAIVE, { ids: done }))).ids as string[]).sort()).toEqual([a, b].sort());
    expect(await marked(a)).toBe(false);
    const log = await h.store.audit.listByOrganization(profileId, 50);
    expect(log.filter((e) => e.action === 'expense.receipts_waived')).toMatchObject([{ metadata: { count: 2 } }]);
  });

  it('all or nothing: one that got its receipt, or is not there, is named and nothing is marked', async () => {
    const { h, owner, profileId, post, expense, marked } = await setup();
    const [a, b] = [await expense(), await expense()];
    await receiptOnExpense(h, owner, profileId, b);
    const conflict = await post(WAIVE, { ids: [a, b] });
    expect(conflict.status).toBe(409);
    expect((await read(conflict)).error.details).toMatchObject({ reason: 'NOT_IN_NEEDS_RECEIPT', id: b });
    const gone = randomUUID();
    const missing = await post(WAIVE, { ids: [a, gone] });
    expect(missing.status).toBe(404);
    expect((await read(missing)).error.details).toMatchObject({ id: gone });
    expect(await marked(a)).toBe(false);
  });

  it('takes 500 and refuses none, 501, a bad id and an extra field', async () => {
    const { post } = await setup();
    const many = (n: number) => Array.from({ length: n }, () => randomUUID());
    for (const body of [{ ids: [] }, { ids: many(501) }, { ids: ['x'] }, { ids: many(1), month: '2026-11' }]) expect((await post(WAIVE, body)).status).toBe(422);
    expect((await post(WAIVE, { ids: many(500) })).status).toBe(404);
  });

  it('reaches only the open profile: another business’s, or a personal profile’s, expense is not found and stays', async () => {
    const { h, owner, post, expense } = await setup();
    const mine = await expense();
    const stranger = await person(h);
    const theirs = await businessOf(h, stranger);
    const foreign = await expense({}, stranger.on(theirs));
    expect((await post(WAIVE, { ids: [mine, foreign] })).status).toBe(404);
    expect((await post(WAIVE, { ids: [mine] }, stranger.on(theirs))).status).toBe(404);
    expect((await h.store.expenses.getById(theirs, foreign))!.receiptWaived).toBeFalsy();
    const own = await expense({}, owner.on(owner.personalId));
    expect((await post(WAIVE, { ids: [own] }, owner.on(owner.personalId))).status).toBe(409);
  });

  it('a bookkeeper marks; a submitter and a reading accountant can’t; a stranger and nobody neither', async () => {
    const { h, owner, profileId, post, expense, marked } = await setup();
    const a = await expense();
    const accountant = await shared(h, owner, profileId);
    const submitter = await member(h, profileId, 'SUBMITTER');
    const refusals: Array<[Record<string, string>, number, string]> = [
      [submitter.on(profileId), 403, 'ROLE_NOT_PERMITTED'],
      [accountant.on(profileId), 403, 'READ_ONLY_PROFILE'],
      [(await person(h)).on(profileId), 404, 'NOT_FOUND'],
      [{}, 401, 'UNAUTHENTICATED'],
    ];
    for (const [headers, status, code] of refusals) {
      const res = await post(WAIVE, { ids: [a] }, headers);
      expect([res.status, (await read(res)).error.code]).toEqual([status, code]);
    }
    expect(await marked(a)).toBe(false);
    expect((await post(WAIVE, { ids: [a] }, (await member(h, profileId, 'BOOKKEEPER')).on(profileId))).status).toBe(200);
  });
});

describe('GET /v1/waiting/{source}', () => {
  it('Needs receipt: past the 50 the page shows, the ones older than a year apart, the count of both', async () => {
    const { get, expense } = await setup();
    const recent: string[] = [];
    for (let i = 0; i < 53; i++) recent.push(await expense());
    const edge = await expense({ occurredOn: '2025-11-06' });
    const old = await expense({ occurredOn: '2025-11-05' });
    const body = await get('/v1/waiting/needs_receipt');
    expect(body).toMatchObject({ source: 'needs_receipt', count: 55, older: { before: '2025-11-06', count: 1 }, notForInvoiceAllowed: null });
    expect(ids(body.items).sort()).toEqual([...recent, edge].sort());
    expect(ids(body.older.items)).toEqual([old]);
    expect(count(await get('/v1/waiting'), 'needs_receipt')).toBe(55);
  });

  it('To issue: oldest first with names, older ones apart; To attach is its name where the business issues elsewhere', async () => {
    const { h, owner, profileId, get, received } = await setup();
    const [late, early, old] = [await received('2026-11-02'), await received('2026-10-01'), await received('2025-01-10')];
    const body = await get('/v1/waiting/to_issue');
    expect(ids(body.items)).toEqual([early, late]);
    expect(body.items[0]).toMatchObject({ action: 'INVOICE', party: 'Amal', amountMinor: '50000' });
    expect(body).toMatchObject({ count: 3, notForInvoiceAllowed: true, older: { count: 1 } });
    expect(ids(body.older.items)).toEqual([old]);
    expect((await h.app.request('/v1/waiting/to_attach', { headers: owner.on(profileId) })).status).toBe(404);
    await setIssuesElsewhere(h, owner, profileId, true);
    expect(await get('/v1/waiting/to_attach')).toMatchObject({ source: 'to_attach', count: 3, items: [{ action: 'ATTACH' }, {}] });
    expect((await h.app.request('/v1/waiting/to_issue', { headers: owner.on(profileId) })).status).toBe(404);
  });

  it('is only for who can open the list, and only for the sections that are marked', async () => {
    const { h, owner, profileId, expense } = await setup();
    await expense();
    const at = async (who: Record<string, string>, source = 'needs_receipt') => (await h.app.request(`/v1/waiting/${source}`, { headers: who })).status;
    expect(await at((await member(h, profileId, 'BOOKKEEPER')).on(profileId))).toBe(200);
    expect(await at((await member(h, profileId, 'SUBMITTER')).on(profileId))).toBe(404);
    expect(await at((await shared(h, owner, profileId)).on(profileId))).toBe(403);
    expect(await at((await person(h)).on(profileId))).toBe(404);
    expect(await at({})).toBe(401);
    expect(await at(owner.on(owner.personalId))).toBe(404);
    expect(await at(owner.on(profileId), 'bill')).toBe(422);
  });
});

describe('Not for invoice is the country’s to allow', () => {
  afterEach(() => void registerPackForTests(IL_PACK));

  it('Israel allows it; a country that doesn’t refuses the mark, says so in the section, and still brings entries back', async () => {
    const { h, owner, profileId, on, get, post, received } = await setup();
    const [a, b] = [await received(), await received()];
    expect((await h.app.request('/v1/issuer', json({ legalName: 'Amal Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
    expect(await read(await post(NOT_FOR_INVOICE, { items: [{ kind: 'received', id: a }], value: true }))).toEqual({ changed: 1 });

    registerPackForTests({ ...IL_PACK, issuing: { ...IL_PACK.issuing, notForInvoiceAllowed: false } });
    expect((await get('/v1/waiting/to_issue')).notForInvoiceAllowed).toBe(false);
    const refused = await post(NOT_FOR_INVOICE, { items: [{ kind: 'received', id: b }], value: true });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'NOT_FOR_INVOICE_NOT_ALLOWED' });
    const single = await h.app.request(`/v1/payments/${b}/not-for-invoice`, json({ value: true }, { ...owner.on(profileId), 'if-match': '1' }, 'PUT'));
    expect((await read(single)).error.details).toMatchObject({ reason: 'NOT_FOR_INVOICE_NOT_ALLOWED' });
    expect(await read(await post(NOT_FOR_INVOICE, { items: [{ kind: 'received', id: a }], value: false }))).toEqual({ changed: 1 });
  });
});

describe('the number beside Waiting for you counts each thing once', () => {
  it('an expense in Needs receipt and in Books check is one; the groups keep their own counts', async () => {
    const { h, get, post, on, expense } = await setup();
    const a = await expense({ category: undefined });
    await expense();
    expect((await h.app.request('/v1/books-check/runs', { method: 'POST', headers: on })).status).toBe(201);
    const latest = (await h.store.booksCheck.latest((await h.store.expenses.getById(on['x-mutaba3a-profile']!, a))!.organizationId))!;
    const again = latest.findings.filter((f: Finding) => f.rule === 'R4').length;
    expect(again).toBe(2);
    const body = await get('/v1/waiting');
    expect(count(body, 'needs_receipt')).toBe(2);
    expect(count(body, 'books_check')).toBe(latest.findings.length);
    expect(body.total).toBe(2 + latest.findings.length - again);
    expect(JSON.stringify(body)).not.toContain('elsewhere');
    expect((await post(WAIVE, { ids: [a] })).status).toBe(200);
    expect(count(await get('/v1/waiting'), 'needs_receipt')).toBe(1);
  });

  it('an expense waiting for approval and for its receipt is one', async () => {
    const { h, profileId, get, expense } = await setup();
    const a = await expense();
    const e = (await h.store.expenses.getById(profileId, a))!;
    await h.store.expenses.update(profileId, a, e.version, { approval: 'PENDING' }, h.now());
    const body = await get('/v1/waiting');
    expect([count(body, 'expense_approval'), count(body, 'needs_receipt'), body.total]).toEqual([1, 1, 1]);
  });
});

describe('the accountant’s missing number', () => {
  it('leaves out the expenses marked Without receipt: on the ask, on the accountant’s Waiting for you and on the owner’s', async () => {
    const { h, owner, profileId, post, get, expense } = await setup({ vatPeriodReminders: true });
    const accountant = await shared(h, owner, profileId);
    expect((await h.app.request(`/v1/profiles/${profileId}/reporting-rhythm`, json({ kind: 'BIMONTHLY', recordsDueDay: 15 }, owner.auth, 'PUT'))).status).toBe(200);
    await h.store.vatPeriods.announce({ organizationId: profileId, periodKey: '2026-B5', at: h.now(), followUpDueAt: new Date(h.now().getTime() + 5 * DAY) });
    const [a] = [await expense({ occurredOn: '2026-10-03' }), await expense({ occurredOn: '2026-10-04' })];
    await receiptOnExpense(h, owner, profileId, await expense({ occurredOn: '2026-10-05' }));
    h.setNow(new Date('2026-11-09T09:00:00Z'));
    const row = (body: Loose, source: string) => body.groups.find((g: Loose) => g.source === source)?.items[0].count;
    const numbers = async () => [
      (await get(`/v1/clients/${profileId}/vat-periods/2026-B5/missing-receipts`, accountant.auth)).count,
      row(await get('/v1/clients/waiting', accountant.auth), 'vat_missing'),
      row(await get('/v1/waiting'), 'vat_period'),
    ];
    expect(await numbers()).toEqual([2, 2, 2]);
    await post(WAIVE, { ids: [a] });
    expect(await numbers()).toEqual([1, 1, 1]);
  });
});

describe('the two marks change no figure, and today’s pages undo them', () => {
  it('Without receipt and Not for invoice leave every report total and All income as they were', async () => {
    const { post, get, expense, received } = await setup();
    const [spent] = [await expense({ amount: '80.00' }), await expense({ amount: '20.00' })];
    const [paid] = [await received(), await received()];
    const range = 'from=2026-11-01&to=2026-11-30';
    const figures = async () => {
      const activity = await get(`/v1/summaries/activity?${range}`);
      const { asOf: _asOf, ...organization } = await get('/v1/summaries/organization');
      return { all: activity.invoiceSplit[0].all, currencies: activity.currencies, organization, expenses: await get(`/v1/summaries/expenses?${range}`) };
    };
    const before = await figures();
    expect(before).toMatchObject({ all: '1000.00', expenses: { currencies: [{ total: '100.00', count: 2 }] } });

    expect((await post(WAIVE, { ids: [spent] })).status).toBe(200);
    expect((await post(NOT_FOR_INVOICE, { items: [{ kind: 'received', id: paid }], value: true })).status).toBe(200);
    expect(await figures()).toEqual(before);
    // Only the split inside All income moves, which is what the mark is for.
    expect((await get(`/v1/summaries/activity?${range}`)).invoiceSplit).toEqual([{ currency: 'ILS', invoiceIncome: '500.00', notForInvoice: '500.00', all: '1000.00' }]);
  });

  it('a payment marked here is in Income’s Without document and in the Not for invoice list, and comes back from there', async () => {
    const { post, get, received } = await setup();
    const [a, b] = [await received(), await received()];
    const items = [{ kind: 'received', id: a }];
    await post(NOT_FOR_INVOICE, { items, value: true });
    expect(ids((await get('/v1/waiting/to_issue')).items)).toEqual([b]);
    expect(((await get('/v1/income/without-document')).items as Loose[]).map((i) => i.id)).toEqual([a]);
    expect(JSON.stringify(await get('/v1/documents-due?view=not-for-invoice'))).toContain(a);
    await post(NOT_FOR_INVOICE, { items, value: false });
    expect((await get('/v1/income/without-document')).items).toEqual([]);
    expect(ids((await get('/v1/waiting/to_issue')).items).sort()).toEqual([a, b].sort());
  });

  it('an expense marked with others here comes back one by one from the expense itself', async () => {
    const { post, get, expense } = await setup();
    const [a, b] = [await expense(), await expense()];
    await post(WAIVE, { ids: [a, b] });
    expect((await post(`/v1/expenses/${a}/receipt-waived`, { waived: false })).status).toBe(200);
    expect(ids((await get('/v1/waiting/needs_receipt')).items)).toEqual([a]);
    expect(((await get('/v1/expenses/without-receipt')).items as Loose[]).map((e) => e.id)).toEqual([b]);
  });
});
