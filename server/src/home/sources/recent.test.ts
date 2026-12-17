import { describe, expect, it } from 'vitest';
import type { HomeContext } from '../context.js';
import { homeCustomers, mergeRecentCustomers } from './customers.js';
import { homeReceived } from './received.js';

/** MUT-2163: the business Home's Received and Customers sections. */
const c = (id: string, name: string, status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE') => ({ id, name, status });

describe('mergeRecentCustomers', () => {
  it('the latest day per customer across sources; newest first, ties by name then id; at most five', () => {
    const out = mergeRecentCustomers(
      [c('a', 'Aya'), c('b', 'Bashar'), c('c', 'Carmel'), c('d', 'Dana'), c('e', 'Eli'), c('f', 'Fadi')],
      [
        { customerId: 'a', on: '2026-12-01' },
        { customerId: 'a', on: '2026-12-10' },
        { customerId: 'a', on: '2026-12-05' },
        { customerId: 'b', on: '2026-12-10' },
        { customerId: 'c', on: '2026-12-10' },
        { customerId: 'd', on: '2026-12-09' },
        { customerId: 'e', on: '2026-12-08' },
        { customerId: 'f', on: '2026-11-01' },
      ],
    );
    expect(out.map((x) => [x.id, x.lastActivityOn])).toEqual([['a', '2026-12-10'], ['b', '2026-12-10'], ['c', '2026-12-10'], ['d', '2026-12-09'], ['e', '2026-12-08']]);
  });

  it('an archived customer is dropped, even with the newest activity; one with no activity is left out', () => {
    expect(mergeRecentCustomers([c('a', 'Aya', 'ARCHIVED'), c('b', 'Bashar'), c('z', 'Zed')], [{ customerId: 'a', on: '2026-12-16' }, { customerId: 'b', on: '2026-12-01' }]).map((x) => x.id)).toEqual(['b']);
  });
});

const day = (s: string) => new Date(`${s}T10:00:00Z`);
function ctxOf(over: { added?: unknown[]; income?: unknown[]; docs?: unknown[]; byId?: Record<string, unknown>; canIssue?: boolean; receipts?: unknown[] }): HomeContext {
  return {
    canIssue: over.canIssue ?? true,
    organization: { id: 'p1', timezone: 'Asia/Jerusalem' },
    store: {
      customers: { listRecent: async () => over.added ?? [], getById: async (_o: string, id: string) => over.byId?.[id] ?? null },
      receivables: { list: async () => ({ items: over.income ?? [], nextCursor: null }) },
      issuing: { list: async () => ({ items: over.docs ?? [], nextCursor: null }) },
      expenseReceipts: { list: async (_o: string, f: { filingStatus?: string }) => ({ items: f.filingStatus === 'FILED' ? (over.receipts ?? []) : [], nextCursor: null }) },
    },
  } as unknown as HomeContext;
}

describe('homeCustomers', () => {
  it('merges the newest added, the income entries and the issued documents; only id, name and a day', async () => {
    const aya = { id: 'a', name: 'Aya', status: 'ACTIVE', createdAt: day('2026-11-01'), email: 'a@x.test', phone: '050', taxId: '123456789' };
    const bashar = { id: 'b', name: 'Bashar', status: 'ACTIVE', createdAt: day('2026-01-01'), email: 'b@x.test', phone: '051', taxId: '987654321' };
    const out = await homeCustomers(
      ctxOf({ added: [aya], income: [{ customerId: 'b', postingDate: '2026-12-02', deletedAt: null }, { customerId: 'gone', postingDate: '2026-12-15', deletedAt: new Date() }], docs: [{ customerId: 'a', documentDate: '2026-12-05' }, { customerId: null, documentDate: '2026-12-09' }], byId: { b: bashar } }),
    );
    expect(out).toEqual([{ id: 'a', name: 'Aya', lastActivityOn: '2026-12-05' }, { id: 'b', name: 'Bashar', lastActivityOn: '2026-12-02' }]);
  });

  it('issued documents count only where the caller can issue', async () => {
    const aya = { id: 'a', name: 'Aya', status: 'ACTIVE', createdAt: day('2026-11-01') };
    const out = await homeCustomers(ctxOf({ canIssue: false, added: [aya], docs: [{ customerId: 'a', documentDate: '2026-12-05' }] }));
    expect(out).toEqual([{ id: 'a', name: 'Aya', lastActivityOn: '2026-11-01' }]);
  });
});

describe('homeReceived', () => {
  it('filed receipts: the approved vendor, else the suggested one, else none; never an amount', async () => {
    const out = await homeReceived(
      ctxOf({
        receipts: [
          { id: 'r1', documentKind: 'TAX_INVOICE', receivedOn: '2026-12-10', approved: { vendor: ' Paz ', amountMinor: '100', currency: 'ILS' }, suggested: null },
          { id: 'r2', documentKind: null, receivedOn: '2026-12-09', approved: { vendor: null, amountMinor: '5', currency: 'ILS' }, suggested: { vendorName: { value: 'Sonol' } } },
          { id: 'r3', receivedOn: '2026-12-08', approved: null, suggested: null },
        ],
      }),
    );
    expect(out).toEqual([
      { id: 'r1', kind: 'TAX_INVOICE', party: 'Paz', receivedOn: '2026-12-10' },
      { id: 'r2', kind: null, party: 'Sonol', receivedOn: '2026-12-09' },
      { id: 'r3', kind: null, party: null, receivedOn: '2026-12-08' },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/amount|minor|currency/i);
  });
});
