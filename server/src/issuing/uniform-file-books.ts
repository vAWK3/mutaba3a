import type { LedgerStore } from '../repositories/ports.js';
import type { UniformFileExpense, UniformFileStreamBooks } from '../jurisdictions/index.js';
import { COUNTED } from '../expenses/approval.js';
import { EARLIEST_ISSUING_DATE } from './uniform-file-source.js';

const DAY_MS = 86_400_000;
export const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
const BOOKS_PAGE = 500;

/** MUT-1156: a profile's live expenses dated in the range (either end open), every page. */
export async function expensesForBooks(store: LedgerStore, organizationId: string, range: { from?: string; to: string }): Promise<UniformFileExpense[]> {
  const out: UniformFileExpense[] = [];
  let cursor = null as Parameters<LedgerStore['expenses']['list']>[2]['cursor'];
  do {
    // MUT-307 (§5.2): the books carry approved expenses only.
    const page = await store.expenses.list(organizationId, { ...(range.from ? { from: range.from } : {}), to: range.to, ...COUNTED }, { limit: BOOKS_PAGE, cursor });
    for (const e of page.items) {
      out.push({ id: e.id, occurredOn: e.occurredOn, amountMinor: e.amountMinor, currency: e.currency, title: e.title, vendor: e.vendor, categoryId: e.categoryId, netMinor: e.netMinor, vatMinor: e.vatMinor, createdAt: e.createdAt });
    }
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

/**
 * MUT-1156 (ADR-397): what the uniform file's journal needs beyond the documents: the range's expenses and categories,
 * the expenses before the range (opening balances) and the refunds credit notes paid out. MUT-875: the documents
 * themselves (the range's, and everything before it) and which tax invoices are settled come a page at a time from
 * `storeUniformFileSource`; the expenses are small rows, held whole.
 */
export async function uniformFileBooksOf(store: LedgerStore, organizationId: string, range: { from: string; to: string }): Promise<UniformFileStreamBooks> {
  const before = dayBefore(range.from);
  const hasHistory = range.from > EARLIEST_ISSUING_DATE;
  const [expenses, historyExpenses, categories, refunds] = await Promise.all([
    expensesForBooks(store, organizationId, range),
    hasHistory ? expensesForBooks(store, organizationId, { to: before }) : [],
    store.expenseCategories.list(organizationId, { includeArchived: true }),
    store.refunds.list(organizationId, {}),
  ]);
  return {
    expenses,
    categories: new Map(categories.map((c) => [c.id, c.name])),
    historyExpenses,
    refunds: new Map(refunds.map((r) => [r.id, { amountMinor: r.amountMinor, currency: r.currency, method: r.method }])),
  };
}
