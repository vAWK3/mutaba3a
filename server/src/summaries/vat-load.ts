import { COUNTED } from '../expenses/approval.js';
import { isTaxInvoiceKind } from '../expenses/backing.js';
import { amountBackingOfReceivable, type IncomeBackingFacts } from '../income/amount-backing.js';
import { listAll } from '../repositories/list-all.js';
import type { BillCursor, ExpenseCursor, LedgerStore, PageCursor, ReceivableRecord } from '../repositories/ports.js';
import { hasNoOwed, outputVatRowOfDocument, outputVatRowsOf, paymentIdsOf, type OutputFacts } from './output-vat.js';
import { vatRowsOf, type VatRow, type VatSources } from './vat-summary.js';

/**
 * MUT-313: a period's VAT rows on the invoice basis, read through the stores' own guarded reads (deleted, PENDING and
 * REJECTED rows stay out). The VAT summary (`/v1/summaries/vat`) and, since MUT-2071, the books band
 * (`/v1/summaries/books`) both read it, so their VAT lines are one figure.
 *
 * MUT-2076: output VAT follows the tax event (`output-vat.ts`), not the Owed's posting date: the tax invoice's date, or a
 * receipt's when the payment came first; never a transaction invoice. This loader is where that rule lives, so every
 * reader of it agrees.
 */
export async function vatSourcesOf(store: LedgerStore, organizationId: string, from: string, to: string): Promise<{ rows: VatRow[]; sources: VatSources }> {
  const [posted, credits, bills, expenses, taxDocuments] = await Promise.all([
    listAll((cursor: PageCursor | null) => store.receivables.list(organizationId, { postedFrom: from, postedTo: to }, { limit: 200, cursor })),
    store.receivables.creditsIn(organizationId, from, to),
    listAll((cursor: BillCursor | null) => store.bills.list(organizationId, { issuedFrom: from, issuedTo: to }, { limit: 200, cursor })),
    listAll((cursor: ExpenseCursor | null) => store.expenses.list(organizationId, { from, to, ...COUNTED }, { limit: 200, cursor })),
    Promise.all((['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT'] as const).map((docType) => listAll((cursor: PageCursor | null) => store.issuing.list(organizationId, { docType, from, to }, { limit: 200, cursor })))).then((pages) => pages.flat()),
  ]);
  // MUT-2029: which bills and expenses carry a tax invoice, one read for the period.
  const kinds = await store.expenseReceipts.kindsOf(organizationId, { expenseIds: expenses.map((e) => e.id), billIds: bills.map((b) => b.id) });
  const taxInvoiceIds = new Set(kinds.filter((k) => isTaxInvoiceKind(k.kind)).flatMap((k) => [k.expenseId, k.billId].filter((id): id is string => id !== null)));

  // MUT-2076: the Owed whose tax event may fall in the period: posted in it, or a tax document or receipt dated in it.
  // MUT-1278: a tax invoice/receipt's Received too, so a 320 whose money pays an Owed is read through that Owed, and one whose money pays none is read on its own.
  // MUT-2167 (ADR-638): a 305 for a receipt links that receipt's Received too; should the Received come to pay an Owed later,
  // the 305 is read through that Owed and not on its own (`hasNoOwed`), so its VAT never counts twice.
  const receiptPayments = [...new Set(taxDocuments.flatMap(paymentIdsOf))];
  const receiptAllocations = (receiptPayments.length ? await store.payments.listAllocationsFor(organizationId, receiptPayments) : []).filter((a) => !a.releasedAt);
  const linkedIds = [...new Set([...taxDocuments.flatMap((d) => [d.receivableId, d.shareReceivableId]), ...receiptAllocations.map((a) => a.receivableId)].filter((id): id is string => id !== null))];
  const owed = [...posted];
  const have = new Set(owed.map((r) => r.id));
  // The Owed of a period's credit notes too: a credit takes off only VAT that was counted.
  const wanted = [...new Set([...linkedIds, ...credits.map((c) => c.receivable.id)])].filter((id) => !have.has(id));
  const fetched = wanted.length ? (await store.receivables.getByIds(organizationId, wanted)).filter((r) => !r.deletedAt) : [];
  const facts = await outputFactsOf(store, organizationId, [...owed, ...fetched]);

  const ungoverned: ReceivableRecord[] = [];
  const outputRows: VatRow[] = [];
  const eventsOf = new Map<string, VatRow[]>();
  const candidates = [...owed, ...fetched.filter((r) => linkedIds.includes(r.id))];
  for (const r of [...owed, ...fetched]) eventsOf.set(r.id, outputVatRowsOf(r, facts.get(r.id)) ?? []);
  for (const r of candidates) {
    if (outputVatRowsOf(r, facts.get(r.id)) === null) {
      if (r.postingDate >= from && r.postingDate <= to) ungoverned.push(r);
    } else outputRows.push(...(eventsOf.get(r.id) ?? []).filter((e) => e.date >= from && e.date <= to));
  }
  // MUT-1278: a 305/320 that no Owed stands behind (a no-client Received's 320) counts from the document itself, on its date.
  const allocatedPayments = new Set(receiptAllocations.map((a) => a.paymentId));
  outputRows.push(...taxDocuments.filter((d) => hasNoOwed(d, allocatedPayments)).map(outputVatRowOfDocument));
  // A credit note takes off VAT that was counted: one on an Owed whose tax event had not happened by then takes off nothing.
  const countedCredits = credits.filter((c) => !facts.has(c.receivable.id) || (eventsOf.get(c.receivable.id) ?? []).some((e) => e.date <= c.credit.effectiveDate));

  const all: VatSources = { receivables: ungoverned, credits: countedCredits, bills, expenses, taxInvoiceIds, outputRows };
  return { rows: vatRowsOf(all), sources: all };
}

/**
 * The documents behind each Owed that has any (a transaction invoice counts as a document), in a fixed number of reads: its live payments, the linked documents and the
 * payment requests' cancellations. Which documents back an Owed is the income backing's own selection
 * (`amountBackingOfReceivable`), so the VAT and the Owed's state read the same documents. An Owed with none is absent.
 */
async function outputFactsOf(store: LedgerStore, organizationId: string, owed: readonly Pick<ReceivableRecord, 'id' | 'origin' | 'originId'>[]): Promise<Map<string, OutputFacts>> {
  const receivables = [...new Map(owed.map((r) => [r.id, r])).values()];
  const out = new Map<string, OutputFacts>();
  if (receivables.length === 0) return out;
  const receivableIds = receivables.map((r) => r.id);
  const on = (await store.payments.listLiveAllocationsOn(organizationId, receivableIds)).filter((a) => a.payment.status === 'POSTED');
  const paymentsOf = new Map<string, string[]>();
  const receivablesOf = new Map<string, string[]>();
  for (const { allocation: a } of on) {
    paymentsOf.set(a.receivableId, [...(paymentsOf.get(a.receivableId) ?? []), a.paymentId]);
    receivablesOf.set(a.paymentId, [...(receivablesOf.get(a.paymentId) ?? []), a.receivableId]);
  }
  const rows = await store.issuing.linkedDocuments(organizationId, {
    receivableIds,
    paymentIds: [...new Set(on.map((a) => a.allocation.paymentId))],
    documentIds: [...new Set(receivables.flatMap((r) => (r.origin === 'ISSUED_DOCUMENT' && r.originId ? [r.originId] : [])))],
  });
  const requests = rows.filter((d) => d.docType === 'PAYMENT_REQUEST').map((d) => d.id);
  const requestFacts = requests.length ? await store.issuing.paymentRequestFacts(organizationId, requests) : new Map();
  const dateOf = new Map(rows.map((d) => [d.id, d]));
  const base: IncomeBackingFacts = {
    documents: rows.map((d) => ({ ...d, cancelled: requestFacts.get(d.id)?.status === 'CANCELLED' })),
    paymentsOf,
    receivablesOf,
    dueEntryIds: new Set(),
    externalEntryIds: new Set(),
    issuesElsewhere: false,
    today: '9999-12-31',
  };
  for (const r of receivables) {
    const backed = amountBackingOfReceivable(r as ReceivableRecord, base).documents.filter((d) => d.roles.length > 0 && d.docType !== 'CREDIT_NOTE');
    // A cancelled transaction invoice still means a document, not a free-standing Owed: it carries no tax event either way.
    if (backed.length === 0 && !rows.some((d) => d.docType === 'PAYMENT_REQUEST' && d.receivableId === r.id)) continue;
    const paidByPayment = new Map(on.filter((a) => a.allocation.receivableId === r.id).map((a) => [a.allocation.paymentId, a.allocation.amountMinor]));
    out.set(r.id, {
      documents: backed.flatMap((d) => {
        const row = dateOf.get(d.id);
        const billsOwed = d.docType === 'TAX_INVOICE' || (d.docType === 'TAX_INVOICE_RECEIPT' && !!row && (row.receivableId === r.id || row.shareReceivableId === r.id || (r.origin === 'ISSUED_DOCUMENT' && r.originId === d.id)));
        return row ? [{ docType: d.docType, documentDate: row.documentDate, paymentIds: [...(row.paymentId ? [row.paymentId] : []), ...row.paymentLineIds], billsOwed }] : [];
      }),
      paidByPayment,
    });
  }
  return out;
}
