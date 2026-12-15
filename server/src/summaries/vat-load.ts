import { COUNTED } from '../expenses/approval.js';
import { isTaxInvoiceKind } from '../expenses/backing.js';
import { listAll } from '../repositories/list-all.js';
import type { BillCursor, ExpenseCursor, LedgerStore, PageCursor } from '../repositories/ports.js';
import { vatRowsOf, type VatRow, type VatSources } from './vat-summary.js';

/**
 * MUT-313: a period's VAT rows on the invoice basis, read through the stores' own guarded reads (deleted, PENDING and
 * REJECTED rows stay out). The VAT summary (`/v1/summaries/vat`) and, since MUT-2071, the books band
 * (`/v1/summaries/books`) both read it, so their VAT lines are one figure.
 */
export async function vatSourcesOf(store: LedgerStore, organizationId: string, from: string, to: string): Promise<{ rows: VatRow[]; sources: VatSources }> {
  const [receivables, credits, bills, expenses] = await Promise.all([
    listAll((cursor: PageCursor | null) => store.receivables.list(organizationId, { postedFrom: from, postedTo: to }, { limit: 200, cursor })),
    store.receivables.creditsIn(organizationId, from, to),
    listAll((cursor: BillCursor | null) => store.bills.list(organizationId, { issuedFrom: from, issuedTo: to }, { limit: 200, cursor })),
    listAll((cursor: ExpenseCursor | null) => store.expenses.list(organizationId, { from, to, ...COUNTED }, { limit: 200, cursor })),
  ]);
  // MUT-2029: which bills and expenses carry a tax invoice, one read for the period.
  const kinds = await store.expenseReceipts.kindsOf(organizationId, { expenseIds: expenses.map((e) => e.id), billIds: bills.map((b) => b.id) });
  const taxInvoiceIds = new Set(kinds.filter((k) => isTaxInvoiceKind(k.kind)).flatMap((k) => [k.expenseId, k.billId].filter((id): id is string => id !== null)));
  const all: VatSources = { receivables, credits, bills, expenses, taxInvoiceIds };
  return { rows: vatRowsOf(all), sources: all };
}
