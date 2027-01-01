import { addDays, todayIn } from '../dates.js';
import { zonedMidnightUtc } from '../expenses/streak.js';
import { COUNTED } from '../expenses/approval.js';
import { isTaxInvoiceKind } from '../expenses/backing.js';
import { amountBackingOfReceivable, type IncomeBackingFacts } from '../income/amount-backing.js';
import { listAll } from '../repositories/list-all.js';
import type { BillCursor, ExpenseCursor, LedgerStore, PageCursor, ReceivableRecord } from '../repositories/ports.js';
import { billsRequestShare, documentsReceipt } from '../issuing/receipt-invoice.js';
import { hasNoOwed, outputVatRowOfCreditNote, outputVatRowOfDocument, outputVatRowsOf, paidMoneyOf, paymentIdsOf, type OutputFacts } from './output-vat.js';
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
  const [posted, credits, bills, expenses, taxDocuments, creditNotes] = await Promise.all([
    listAll((cursor: PageCursor | null) => store.receivables.list(organizationId, { postedFrom: from, postedTo: to }, { limit: 200, cursor })),
    store.receivables.creditsIn(organizationId, from, to),
    listAll((cursor: BillCursor | null) => store.bills.list(organizationId, { issuedFrom: from, issuedTo: to }, { limit: 200, cursor })),
    listAll((cursor: ExpenseCursor | null) => store.expenses.list(organizationId, { from, to, ...COUNTED }, { limit: 200, cursor })),
    Promise.all((['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT'] as const).map((docType) => listAll((cursor: PageCursor | null) => store.issuing.list(organizationId, { docType, from, to }, { limit: 200, cursor })))).then((pages) => pages.flat()),
    listAll((cursor: PageCursor | null) => store.issuing.list(organizationId, { docType: 'CREDIT_NOTE', from, to }, { limit: 200, cursor })),
  ]);
  // MUT-2029: which bills and expenses carry a tax invoice, one read for the period.
  const kinds = await store.expenseReceipts.kindsOf(organizationId, { expenseIds: expenses.map((e) => e.id), billIds: bills.map((b) => b.id) });
  const taxInvoiceIds = new Set(kinds.filter((k) => isTaxInvoiceKind(k.kind)).flatMap((k) => [k.expenseId, k.billId].filter((id): id is string => id !== null)));

  // MUT-2076: the Owed whose tax event may fall in the period: posted in it, or a tax document or receipt dated in it.
  // MUT-1278: a tax invoice/receipt's Received too, so a 320 whose money pays an Owed is read through that Owed, and one whose money pays none is read on its own.
  // MUT-2167 (ADR-642): a 305 for a receipt links that receipt's Received too; should the Received come to pay an Owed later,
  // the 305 is read through that Owed and not on its own (`hasNoOwed`), so its VAT never counts twice.
  // MUT-2194 (ADR-642 point 7): the 305s with no Owed of their own that the period's documents are, or credit. A credit note on
  // one has no ledger credit (`creditId` null), so its VAT is read here: through the request's Owed, or from the note itself.
  const unowned = await creditedInvoicesOf(store, organizationId, [...taxDocuments.filter((d) => d.docType === 'TAX_INVOICE' && d.receivableId === null).map((d) => d.id), ...creditNotes.flatMap((n) => (n.creditId === null && n.originalId ? [n.originalId] : []))]);
  const receiptNotes = creditNotes.filter((n) => n.creditId === null && n.originalId !== null && unowned.get(n.originalId)?.kind === 'receipt');
  const creditedReceiptInvoice = (d: { id: string }) => unowned.get(d.id)?.kind === 'receipt' && unowned.get(d.id)!.credited !== null;
  const receiptPayments = [...new Set(taxDocuments.flatMap(paymentIdsOf))];
  // MUT-2836 (ADR-829): the money's whole history: a receipt's stays counted on its date, and a return or money put to use
  // again counts on its own day, so the Owed of those of the period are read too.
  const timezone = (await store.organizations.getById(organizationId))?.timezone ?? 'UTC';
  const dayOf = (at: Date) => todayIn(timezone, at);
  const history = await store.payments.allocationHistory(organizationId, { paymentIds: receiptPayments, bounced: { from, to }, reused: { from: zonedMidnightUtc(from, timezone), to: new Date(zonedMidnightUtc(addDays(to, 1), timezone).getTime() - 1) } });
  const ofReceipts = new Set(receiptPayments);
  const receiptAllocations = history.filter((a) => !a.releasedAt && ofReceipts.has(a.paymentId));
  const linkedIds = [...new Set([...taxDocuments.flatMap((d) => [d.receivableId, d.shareReceivableId]), ...[...unowned.values()].map((i) => i.shareReceivableId), ...paidMoneyOf(history, dayOf).keys()].filter((id): id is string => id !== null))];
  const owed = [...posted];
  const have = new Set(owed.map((r) => r.id));
  // The Owed of a period's credit notes too: a credit takes off only VAT that was counted.
  const wanted = [...new Set([...linkedIds, ...credits.map((c) => c.receivable.id)])].filter((id) => !have.has(id));
  const fetched = wanted.length ? (await store.receivables.getByIds(organizationId, wanted)).filter((r) => !r.deletedAt) : [];
  const facts = await outputFactsOf(store, organizationId, [...owed, ...fetched], dayOf);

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
  // MUT-2836: a 320 whose money a credit note took off its Owed still counts there; a receipt's 305 issued since counts on its own.
  const everAllocated = new Set([...allocatedPayments, ...history.filter((a) => a.byCreditNote).map((a) => a.paymentId)]);
  // MUT-2194: so does a receipt's 305 that credit notes cover in full, whatever its Received pays since; each note takes its own VAT off.
  outputRows.push(...taxDocuments.filter((d) => creditedReceiptInvoice(d) || hasNoOwed(d, d.docType === 'TAX_INVOICE_RECEIPT' ? everAllocated : allocatedPayments)).map(outputVatRowOfDocument));
  outputRows.push(...receiptNotes.map(outputVatRowOfCreditNote));
  // A credit note takes off VAT that was counted: one on an Owed whose tax event had not happened by then takes off nothing.
  const countedCredits = credits.filter((c) => !facts.has(c.receivable.id) || (eventsOf.get(c.receivable.id) ?? []).filter((e) => e.date <= c.credit.effectiveDate).reduce((sum, e) => sum + e.grossMinor, 0n) > 0n);

  const all: VatSources = { receivables: ungoverned, credits: countedCredits, bills, expenses, taxInvoiceIds, outputRows };
  return { rows: vatRowsOf(all), sources: all };
}

interface UnownedInvoice {
  kind: 'receipt' | 'request';
  shareReceivableId: string | null;
  /** The credit note that brought it to nothing (the last one); null while any of it stands. */
  credited: { noteId: string; date: string } | null;
}

/** MUT-2194: of these documents, the tax invoices with no Owed of their own, each with whether credit notes cover it in full; one read. */
async function creditedInvoicesOf(store: LedgerStore, organizationId: string, ids: readonly string[]): Promise<Map<string, UnownedInvoice>> {
  const out = new Map<string, UnownedInvoice>();
  const wanted = new Set(ids);
  if (wanted.size === 0) return out;
  const rows = await store.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds: [], documentIds: [...wanted] });
  for (const d of rows) {
    if (!wanted.has(d.id) || (!documentsReceipt(d) && !billsRequestShare(d))) continue;
    const notes = rows.filter((n) => n.docType === 'CREDIT_NOTE' && n.originalId === d.id).sort((a, b) => a.number - b.number);
    const last = notes[notes.length - 1];
    const whole = last !== undefined && notes.reduce((sum, n) => sum + n.grossMinor, 0n) >= d.grossMinor;
    out.set(d.id, { kind: documentsReceipt(d) ? 'receipt' : 'request', shareReceivableId: d.shareReceivableId, credited: whole ? { noteId: last.id, date: last.documentDate } : null });
  }
  return out;
}

/**
 * The documents behind each Owed that has any (a transaction invoice counts as a document), in a fixed number of reads: its payments' history, the linked documents and the
 * payment requests' cancellations. Which documents back an Owed is the income backing's own selection
 * (`amountBackingOfReceivable`), so the VAT and the Owed's state read the same documents. An Owed with none is absent.
 */
async function outputFactsOf(store: LedgerStore, organizationId: string, owed: readonly Pick<ReceivableRecord, 'id' | 'origin' | 'originId'>[], dayOf: (at: Date) => string): Promise<Map<string, OutputFacts>> {
  const receivables = [...new Map(owed.map((r) => [r.id, r])).values()];
  const out = new Map<string, OutputFacts>();
  if (receivables.length === 0) return out;
  const receivableIds = receivables.map((r) => r.id);
  const money = paidMoneyOf(await store.payments.allocationHistory(organizationId, { receivableIds }), dayOf);
  const paymentsOf = new Map<string, string[]>();
  const receivablesOf = new Map<string, string[]>();
  for (const id of receivableIds) {
    for (const { paymentId } of money.get(id) ?? []) {
      paymentsOf.set(id, [...(paymentsOf.get(id) ?? []), paymentId]);
      receivablesOf.set(paymentId, [...(receivablesOf.get(paymentId) ?? []), id]);
    }
  }
  const rows = await store.issuing.linkedDocuments(organizationId, {
    receivableIds,
    paymentIds: [...receivablesOf.keys()],
    documentIds: [...new Set(receivables.flatMap((r) => (r.origin === 'ISSUED_DOCUMENT' && r.originId ? [r.originId] : [])))],
  });
  const requests = rows.filter((d) => d.docType === 'PAYMENT_REQUEST').map((d) => d.id);
  const requestFacts = requests.length ? await store.issuing.paymentRequestFacts(organizationId, requests) : new Map();
  const dateOf = new Map(rows.map((d) => [d.id, d]));
  const unowned = await creditedInvoicesOf(store, organizationId, rows.filter((d) => d.docType === 'TAX_INVOICE' && d.receivableId === null).map((d) => d.id));
  // MUT-2836: a charge whose cheque was returned and that was credited too (a terms correction): few, so read one by one.
  const creditsOf = new Map(await Promise.all(receivables.filter((r) => money.get(r.id)?.some((m) => m.bouncedOn !== null)).map(async (r) => [r.id, (await store.receivables.listCredits(organizationId, r.id)).map((c) => ({ on: c.effectiveDate, minor: c.amountMinor }))] as const)));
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
    const backed = amountBackingOfReceivable(r as ReceivableRecord, base).documents.filter((d) => d.roles.length > 0 && d.docType !== 'CREDIT_NOTE' && !(unowned.get(d.id)?.kind === 'receipt' && unowned.get(d.id)!.credited));
    // A cancelled transaction invoice still means a document, not a free-standing Owed: it carries no tax event either way.
    if (backed.length === 0 && !rows.some((d) => d.docType === 'PAYMENT_REQUEST' && d.receivableId === r.id)) continue;
    out.set(r.id, {
      documents: backed.flatMap((d) => {
        const row = dateOf.get(d.id);
        const billsOwed = d.docType === 'TAX_INVOICE' || (d.docType === 'TAX_INVOICE_RECEIPT' && !!row && (row.receivableId === r.id || row.shareReceivableId === r.id || (r.origin === 'ISSUED_DOCUMENT' && r.originId === d.id)));
        const credited = unowned.get(d.id)?.credited;
        // MUT-2835 (ADR-830): a receipt's rest counts on the date of the tax invoice issued for it, as a whole receipt's does.
        const restInvoice = d.docType === 'RECEIPT' ? rows.find((i) => i.docType === 'TAX_INVOICE' && i.receivableId === r.id && i.originalId === d.id) : undefined;
        return row ? [{ docType: d.docType, documentDate: restInvoice && restInvoice.documentDate > row.documentDate ? restInvoice.documentDate : row.documentDate, issuedAt: row.issuedAt, paymentIds: [...(row.paymentId ? [row.paymentId] : []), ...row.paymentLineIds], billsOwed, ...(credited ? { credited: { invoiceId: d.id, ...credited } } : {}) }] : [];
      }),
      money: money.get(r.id) ?? [],
      credits: creditsOf.get(r.id) ?? [],
    });
  }
  return out;
}
