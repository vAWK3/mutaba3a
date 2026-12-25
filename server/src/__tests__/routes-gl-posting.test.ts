import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { memoryServerEvents } from '../analytics/server-events.js';
import { reportPosted } from '../general-ledger/events.js';
import { releaseHeldEvents } from '../general-ledger/partner-events/post.js';
import { addAccount, openBooks, putMapping } from '../general-ledger/service.js';
import { enableMemoryPosting } from '../repositories/memory-gl-posting.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, idem, json, person, read, T0, type Loose } from './helpers/accountants.js';

/**
 * MUT-1282 AC 5: what the phone and the portal write through the API posts to the books, one test per write path the phone
 * uses; the answers are the same with books and without.
 */
async function setup(books: boolean, over: Partial<AppDependencies> = {}) {
  const store = new MemoryLedgerStore();
  const events = memoryServerEvents();
  enableMemoryPosting(store, { now: () => T0, onPosted: (_id, result) => reportPosted(result, events, { warn: () => {} }) });
  const h = accountantHarness({ store, cheques: true, supplierCredits: true, ...over } as never);
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  if (books) await openBooks(store, (await store.organizations.getById(profileId))!, { at: T0, status: 'ACTIVE' });
  const codes = new Map((await store.generalLedger.read(profileId)).accounts.map((a) => [a.id, a.code]));
  const call = async (method: string, path: string, body?: unknown, version?: number): Promise<Loose> => {
    const headers = { ...owner.on(profileId), ...idem(), ...(version === undefined ? {} : { 'if-match': String(version) }) };
    const res = await h.app.request(path, body === undefined ? { method, headers } : json(body, headers, method));
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? null : read(res);
  };
  const post = (path: string, body: unknown = {}) => call('POST', path, body);
  const journal = async () => (await store.generalLedger.listEntries(profileId, {}, { limit: 200, cursor: null })).items.reverse();
  const balances = async () => {
    const sums = new Map<string, bigint>();
    for (const l of (await journal()).flatMap((e) => e.lines)) sums.set(codes.get(l.accountId)!, (sums.get(codes.get(l.accountId)!) ?? 0n) + l.debitMinor - l.creditMinor);
    return Object.fromEntries([...sums].filter(([, v]) => v !== 0n).sort());
  };
  const customerId = ((await store.customers.create({ organizationId: profileId, name: 'Acme', email: null, phone: null, notes: null }, T0)) as { id: string }).id;
  return { store, h, owner, profileId, call, post, journal, balances, customerId, events };
}
const on = { currency: 'ILS', occurredOn: '2026-11-02' };

describe('the phone’s writes post (MUT-1282)', () => {
  it('Received and Owed, and undoing them', async () => {
    const { post, call, balances, customerId, events } = await setup(true);
    const received = await post('/v1/income', { kind: 'received', amount: '50.00', ...on, customerId, method: 'CASH' });
    expect(await balances()).toEqual({ 1100: 5000n, 4000: -5000n });
    expect(events.events).toEqual([{ name: 'gl_entry_posted', properties: { kind: 'source', source_type: 'payment', entries: 1 } }]);
    const owed = await post('/v1/income', { kind: 'owed', amount: '80.00', ...on, customerId });
    expect(await balances()).toEqual({ 1100: 5000n, 1300: 8000n, 4000: -13000n });
    for (const { id } of [received, owed]) await call('DELETE', `/v1/income/${id}`);
    expect(await balances()).toEqual({});
  });

  it('an expense: added, edited, deleted', async () => {
    const { post, call, balances, journal } = await setup(true);
    const e = await post('/v1/expenses', { amount: '118.00', ...on, vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 }, paidWith: 'CARD' });
    expect(await balances()).toEqual({ 1200: -11800n, 1400: 1800n, 5000: 10000n });
    const renamed = await call('PATCH', `/v1/expenses/${e.id}`, { title: 'Paper' }, e.version);
    expect(await journal()).toHaveLength(1);
    await call('PATCH', `/v1/expenses/${e.id}`, { amount: '236.00' }, renamed.version);
    expect((await balances())['1200']).toBe(-23600n);
    await call('DELETE', `/v1/expenses/${e.id}`);
    expect(await balances()).toEqual({});
  });

  it('an inbox entry filed as an expense and as income', async () => {
    const { post, balances, customerId } = await setup(true);
    const entry = async (kind: 'income' | 'expense') => (await post('/v1/inbox', { kind, amount: '40.00', currency: 'ILS', occurredOn: '2026-11-02' })).id as string;
    await post(`/v1/inbox/${await entry('expense')}/file-as-expense`, {});
    await post(`/v1/inbox/${await entry('income')}/file-as-income`, { kind: 'received', customerId, method: 'BANK' });
    expect(await balances()).toEqual({ 4000: -4000n, 5000: 4000n });
  });

  it('an exchange, and a bill paid and reversed', async () => {
    const { store, post, balances } = await setup(true);
    await store.fxDaily.put({ date: '2026-11-01', base: 'EUR', quote: 'USD', rate: '1.00000000', publishedOn: '2026-11-01', source: 'ECB', fetchedAt: T0 });
    await store.fxDaily.put({ date: '2026-11-01', base: 'EUR', quote: 'ILS', rate: '4.00000000', publishedOn: '2026-11-01', source: 'ECB', fetchedAt: T0 });
    await post('/v1/conversions', { amount: '10.00', currency: 'USD', toAmount: '39.00', toCurrency: 'ILS', occurredOn: '2026-11-02' });
    expect(await balances()).toEqual({ 1200: -100n, 5800: 100n });
    const bill = await post('/v1/bills', { vendor: 'Al-Quds Stationery', currency: 'ILS', amount: '118.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 }, issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Paper' });
    const paid = await post('/v1/bill-payments', { currency: 'ILS', amount: '118.00', paidOn: '2026-11-05', method: 'CASH', allocations: [{ billId: bill.id, amount: '118.00' }] });
    expect(await balances()).toEqual({ 1100: -11800n, 1200: -100n, 1400: 1800n, 5000: 10000n, 5800: 100n });
    await post(`/v1/bill-payments/${paid.id}/reverse`, { reason: 'mistake' });
    expect(await balances()).toMatchObject({ 2100: -11800n });
  });

  it('Pay yourself (MUT-2531): recorded from You or the business, posted once on the business; a retry, an edit, an undo, a closed month', async () => {
    const { store, h, owner, profileId, call, journal, balances } = await setup(true, { ownWithdrawals: true });
    await store.taxIdentities.put(profileId, { legalName: null, tradeName: null, businessType: 'LICENSED', incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, null, T0);
    const key = idem();
    const fromYou = () => h.app.request('/v1/own-withdrawals', json({ businessId: profileId, amount: '5000.00', currency: 'ILS', occurredOn: '2026-11-02', note: 'Ring' }, { ...owner.on(owner.personalId), ...key }));
    const [first, again] = [await fromYou(), await fromYou()];
    expect([first.status, again.status]).toEqual([201, 201]);
    const { withdrawal } = await read(first);
    expect(await balances()).toEqual({ 1200: -500000n, 3200: 500000n });
    const [entry, ...rest] = await journal();
    expect(rest).toEqual([]);
    // Nothing of the person's in the books: no note, no name.
    expect(entry).toMatchObject({ sourceType: 'own_withdrawal', sourceId: withdrawal.id, memo: null, actorId: null });
    expect((await store.generalLedger.read(owner.personalId)).books).toBeNull();

    await call('PATCH', `/v1/own-withdrawals/${withdrawal.id}`, { amount: '4500.00' }, 1);
    expect(await balances()).toEqual({ 1200: -450000n, 3200: 450000n });
    expect((await store.organizations.closeMonth(profileId, '2026-11', null, T0, { actorId: owner.userId, requestId: null })).kind).toBe('closed');
    await expect(call('DELETE', `/v1/own-withdrawals/${withdrawal.id}`, undefined, 2)).rejects.toThrow(/409 .*PERIOD_CLOSED/);
    await store.organizations.reopenMonth(profileId, '2026-11', 'late', T0, { actorId: owner.userId, requestId: null });
    await call('DELETE', `/v1/own-withdrawals/${withdrawal.id}`, undefined, 2);
    expect(await balances()).toEqual({});
    expect((await journal()).map((e) => e.kind).sort()).toEqual(['REVERSAL', 'REVERSAL', 'SOURCE', 'SOURCE']);
  });

  it('a profile without books answers the same and keeps no journal', async () => {
    const shape = async (books: boolean) => {
      const w = await setup(books);
      const received = await w.post('/v1/income', { kind: 'received', amount: '50.00', ...on, customerId: w.customerId, method: 'CASH' });
      const expense = await w.post('/v1/expenses', { amount: '118.00', ...on });
      const strip = (row: Loose) => JSON.parse(JSON.stringify(row, (key, value) => (/(^id|Id|At|number)$/.test(key) ? undefined : value)));
      return { answers: [strip(received), strip(expense)], entries: (await w.journal()).length, events: w.events.events.length };
    };
    const [without, withBooks] = [await shape(false), await shape(true)];
    expect(without.answers).toEqual(withBooks.answers);
    expect([without.entries, without.events, withBooks.entries]).toEqual([0, 0, 2]);
  });
});

describe('payroll from an HR app beside the salary expense (MUT-1689)', () => {
  /** The contract's own example, so the page and the API can't drift apart. */
  const page = readFileSync(new URL('../../../docs/contracts/payroll-posting.md', import.meta.url), 'utf8');
  const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(page)![1]!);
  const token = { 'x-service-token': 'mthool-service-token-with-at-least-32-chars' };

  it('counts wages once: the run owes the net pay and the Salaries expense pays it off', async () => {
    const w = await setup(true, { generalLedger: {}, partnerServiceTokens: { MTHOOL: token['x-service-token'] } });
    await w.store.integrations.connect({ organizationId: w.profileId, provider: 'MTHOOL', externalTenantId: 'mt-1', displayName: 'HR', connectedByApiKeyId: null, at: T0 });
    const send = (body: unknown, key: string) => w.h.app.request(`/partner/v1/MTHOOL/profiles/${w.profileId}/ledger/events`, json(body, { ...token, 'idempotency-key': key }));

    const held = await send(example, 'run-2026-12-v1');
    expect(held.status, await held.clone().text()).toBe(202);
    const { roles } = await read(held);
    expect(roles).toEqual(['income_tax_due', 'national_insurance_due', 'net_pay_due', 'pension_due', 'severance_due'].map((r) => `MTHOOL:payroll.run_summary:${r}`));

    const account = (code: string, nameEn: string) => addAccount(w.store, w.profileId, { code, nameAr: nameEn, nameEn, nameHe: nameEn, type: 'LIABILITY' });
    const [payable, authorities] = [await account('2250', 'Wages payable'), await account('2260', 'Payroll authorities')];
    const salaries = ((await w.call('GET', '/v1/expense-categories')).items as Array<{ id: string; name: string }>).find((c) => c.name === 'Salaries' || c.name === 'رواتب وأجور')!;
    for (const key of roles as string[]) await putMapping(w.store, w.profileId, { kind: 'PARTNER_EVENT', key, accountId: key.endsWith(':net_pay_due') ? payable.id : authorities.id, expectedVersion: null });
    await putMapping(w.store, w.profileId, { kind: 'EXPENSE_CATEGORY', key: salaries.id, accountId: payable.id, expectedVersion: null });
    expect(await releaseHeldEvents(w.store, w.profileId, T0)).toHaveLength(1);

    const run = { 5400: 2500000n, 5410: 432500n, 1200: 0n };
    const sums = async () => {
      const codes = new Map((await w.store.generalLedger.read(w.profileId)).accounts.map((a) => [a.id, a.code]));
      const out: Record<string, bigint> = {};
      for (const l of (await w.journal()).flatMap((e) => e.lines)) out[codes.get(l.accountId)!] = (out[codes.get(l.accountId)!] ?? 0n) + l.debitMinor - l.creditMinor;
      return out;
    };
    expect(await sums()).toEqual({ 5400: run[5400], 5410: run[5410], 2250: -1895000n, 2260: -1037500n });
    await w.post('/v1/expenses', { amount: '18950.00', ...on, categoryId: salaries.id, paidWith: 'BANK' });
    expect(await sums()).toEqual({ 5400: run[5400], 5410: run[5410], 2250: 0n, 2260: -1037500n, 1200: -1895000n });

    // Sent again, nothing more; corrected, the first run is undone in the same move.
    expect((await send(example, 'run-2026-12-v1')).status).toBe(202);
    const raised = { ...example, supersedes: 'run-2026-12-v1', payload: { ...example.payload, grossPayMinor: example.payload.grossPayMinor + 10000, netPayMinor: example.payload.netPayMinor + 10000 } };
    expect((await send(raised, 'run-2026-12-v2')).status).toBe(201);
    expect(await sums()).toEqual({ 5400: 2510000n, 5410: run[5410], 2250: -10000n, 2260: -1037500n, 1200: -1895000n });
  });

  it('takes nothing about a person', async () => {
    const w = await setup(true, { generalLedger: {}, partnerServiceTokens: { MTHOOL: token['x-service-token'] } });
    await w.store.integrations.connect({ organizationId: w.profileId, provider: 'MTHOOL', externalTenantId: 'mt-1', displayName: 'HR', connectedByApiKeyId: null, at: T0 });
    const send = (body: unknown) => w.h.app.request(`/partner/v1/MTHOOL/profiles/${w.profileId}/ledger/events`, json(body, { ...token, ...idem() }));
    const refused = [
      { ...example, payload: { ...example.payload, employeeName: 'Rana Haddad' } },
      { ...example, payload: { ...example.payload, employeeCount: 1 } },
      { ...example, payload: { ...example.payload, deductions: [{ kind: 'income_tax', amountMinor: 605000, employeeId: '1' }] } },
      { ...example, reference: { externalId: 'Rana Haddad' } },
      { ...example, reference: { externalId: 'run-1', label: 'Rana Haddad' } },
      { ...example, note: 'Rana Haddad' },
    ];
    for (const body of refused) expect((await send(body)).status).toBe(422);
    expect(await w.store.generalLedger.heldPartnerEvents(w.profileId)).toEqual([]);
  });
});
