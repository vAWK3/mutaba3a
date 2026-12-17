import { describe, expect, it } from 'vitest';
import type { HomeContext } from './context.js';
import { buildHome } from './payload.js';
import type { HomeCandidate } from './types.js';

/** MUT-2043 (ADR-630): one slow or failing source never blanks Home. The needs-you sources are replaced; the store is empty. */
const emptyStore = {
  expenseReceipts: { list: async () => ({ items: [], nextCursor: null }) },
  customers: { listRecent: async () => [], getById: async () => null },
  receivables: { list: async () => ({ items: [], nextCursor: null }) },
  issuing: { list: async () => ({ items: [], nextCursor: null }) },
};
const ctx = { store: emptyStore, organization: { id: 'p1', timezone: 'Asia/Jerusalem' }, owner: false, canIssue: false, flags: { statements: false }, today: '2026-12-16', now: new Date('2026-12-16T08:00:00Z') } as unknown as HomeContext;
const bill: HomeCandidate = { id: 'bill_due:b1', type: 'bill_due', urgency: 'due', dueOn: '2026-12-18', subject: { kind: 'bill', id: 'b1' }, target: { route: 'bill', params: { billId: 'b1' } } };

describe('buildHome (MUT-2043)', () => {
  it('a source past its budget is dropped and named; the others still show', async () => {
    const failed: string[] = [];
    const out = await buildHome(ctx, {
      budgetMs: 20,
      sources: { bills: async () => [bill], slow: () => new Promise((resolve) => setTimeout(() => resolve([]), 200)) },
      onSourceFailed: (source, reason) => failed.push(`${source}:${reason}`),
    });
    expect(out.needsYou).toEqual({ status: 'partial', cards: [{ ...bill, rank: 1 }], overflow: {} });
    expect(failed).toEqual(['slow:timeout']);
    expect(out.accountant).toBeNull();
    expect(out.documents).toEqual({ status: 'ok', items: [] });
    expect(out.received).toEqual({ status: 'ok', items: [] });
    expect(out.customers).toEqual({ status: 'ok', items: [] });
  });

  it('Received and Customers fail on their own (MUT-2163): status error, the rest intact', async () => {
    const failed: string[] = [];
    const broken = { ...ctx, store: { ...emptyStore, expenseReceipts: { list: async () => Promise.reject(new Error('down')) }, customers: { listRecent: async () => Promise.reject(new Error('down')), getById: async () => null } } } as unknown as HomeContext;
    const out = await buildHome(broken, { sources: { bills: async () => [bill] }, onSourceFailed: (source) => failed.push(source) });
    expect(out.received).toEqual({ status: 'error', items: [] });
    expect(out.customers).toEqual({ status: 'error', items: [] });
    expect(out.documents).toEqual({ status: 'ok', items: [] });
    expect(out.needsYou.status).toBe('ok');
    expect(failed.sort()).toEqual(['customers', 'received']);
  });

  it('no nudges while a source failed (it may be hiding a real card)', async () => {
    const out = await buildHome(ctx, { sources: { broken: async () => Promise.reject(new Error('down')) }, onSourceFailed: () => undefined });
    expect(out.needsYou).toEqual({ status: 'partial', cards: [], overflow: {} });
  });
});
