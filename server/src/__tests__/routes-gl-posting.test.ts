import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { reportPosted } from '../general-ledger/events.js';
import { openBooks } from '../general-ledger/service.js';
import { enableMemoryPosting } from '../repositories/memory-gl-posting.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, idem, json, person, read, T0, type Loose } from './helpers/accountants.js';

/**
 * MUT-1282 AC 5: what the phone and the portal write through the API posts to the books, one test per write path the phone
 * uses; the answers are the same with books and without.
 */
async function setup(books: boolean) {
  const store = new MemoryLedgerStore();
  const events = memoryServerEvents();
  enableMemoryPosting(store, { now: () => T0, onPosted: (_id, result) => reportPosted(result, events, { warn: () => {} }) });
  const h = accountantHarness({ store, cheques: true, supplierCredits: true } as never);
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
