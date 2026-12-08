import { describe, expect, it } from 'vitest';
import { accountantHarness, ADMIN, businessOf, expenseOn, json, person, read, receiptedExpenseOn, shared, type Loose } from './helpers/accountants.js';

/**
 * MUT-1219 (AC6): an accountant reads a client's books-check report with the client's plan, and its `subjects` hold
 * what an accountant sees of the books: only the expenses with a receipt (store-guard.ts accountantExpenseView).
 */
describe('MUT-1219 an accountant reads the report’s subjects as they see the books', () => {
  it('the owner sees every expense the findings name; the accountant only those with a receipt', async () => {
    const h = accountantHarness({ booksCheck: { fx: null }, receiptsLibrary: true });
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'BUSINESS', reason: 'MUT-1219 test' }, ADMIN))).status).toBe(201);
    const bare = await expenseOn(h, owner, profileId, 'Typed, no receipt');
    const withReceipt = await receiptedExpenseOn(h, owner, profileId, 'With its receipt');
    const accountant = await shared(h, owner, profileId);

    expect((await h.app.request('/v1/books-check/runs', { method: 'POST', headers: owner.on(profileId) })).status).toBe(201);
    const asOwner = await read(await h.app.request('/v1/books-check/latest', { headers: owner.on(profileId) }));
    const named = new Set(asOwner.findings.flatMap((f: Loose) => f.expenseIds as string[]));
    expect(named).toEqual(new Set([bare, withReceipt]));
    expect(Object.keys(asOwner.subjects.expenses).sort()).toEqual([bare, withReceipt].sort());

    const asAccountant = await read(await h.app.request('/v1/books-check/latest', { headers: accountant.on(profileId) }));
    expect(asAccountant.access).toBe('full');
    expect(Object.keys(asAccountant.subjects.expenses)).toEqual([withReceipt]);
    expect(asAccountant.subjects.expenses[withReceipt]).toMatchObject({ hasReceipt: true, amountMinor: '1200', currency: 'ILS' });
  });
});
