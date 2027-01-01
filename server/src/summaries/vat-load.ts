import { addDays, todayIn } from '../dates.js';
import { zonedMidnightUtc } from '../expenses/streak.js';
import { COUNTED } from '../expenses/approval.js';
import { isTaxInvoiceKind } from '../expenses/backing.js';
import { amountBackingOfReceivable, type IncomeBackingFacts } from '../income/amount-backing.js';
import { listAll } from '../repositories/list-all.js';
import type { BillCursor, ExpenseCursor, LedgerStore, PageCursor, ReceivableRecord } from '../repositories/ports.js';
import { billsRequestShare, documentsReceipt } from '../issuing/receipt-invoice.js';
import { correctedInto, countsThroughOwed, countedByItself, onCorrected, outputVatRowOfCreditNote, outputVatRowOfDocument, outputVatRowsOf, paidMoneyOf, paidOwedBy, paymentIdsOf, type OutputFacts, type OwedCredit, type PaidMoney } from './output-vat.js';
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
  // MUT-1278, MUT-2167: a tax document's Received too: a 320 or a receipt's 305 with no Owed of its own counts by itself, for
  // what its money had not paid an Owed by the time it was issued (`countedByItself`, `paidOwedBy`).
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
  const used = paidMoneyOf(history, dayOf);
  const linkedIds = [...new Set([...taxDocuments.flatMap((d) => [d.receivableId, d.shareReceivableId]), ...[...unowned.values()].map((i) => i.shareReceivableId), ...used.keys()].filter((id): id is string => id !== null))];
  const owed = [...posted];
  const have = new Set(owed.map((r) => r.id));
  // The Owed of a period's credits too: a credit takes off only VAT that was counted.
  const wanted = [...new Set([...linkedIds, ...credits.map((c) => c.receivable.id)])].filter((id) => !have.has(id));
  const fetched = wanted.length ? (await store.receivables.getByIds(organizationId, wanted)).filter((r) => !r.deletedAt) : [];
  // MUT-2845: a charge and the ones its agreement's corrections put in its place are one charge with one history.
  const agreements = await store.receivables.correctedCharges(organizationId, [...owed, ...fetched].filter((r) => r.agreementId).map((r) => r.id));
  const loaded = new Set([...owed, ...fetched].map((r) => r.id));
  fetched.push(...agreements.flatMap((a) => a.charges.map((c) => c.receivable)).filter((r) => !loaded.has(r.id)));
  const { facts, into } = await outputFactsOf(store, organizationId, [...owed, ...fetched], correctedInto(agreements), dayOf);
  const grossOf = new Map([...owed, ...fetched].map((r) => [r.id, r.grossMinor]));
  const money = onCorrected(used, into, (id) => grossOf.get(id) ?? 0n);

  const ungoverned: ReceivableRecord[] = [];
  const outputRows: VatRow[] = [];
  for (const r of [...owed, ...fetched]) {
    if (into.has(r.id)) continue;
    const events = outputVatRowsOf(r, facts.get(r.id));
    if (events === null) {
      if (r.postingDate >= from && r.postingDate <= to) ungoverned.push(r);
    } else outputRows.push(...events.filter((e) => e.date >= from && e.date <= to));
  }
  // MUT-2194: a receipt's 305 that credit notes cover in full counts whole, and each note takes its own VAT off.
  const alone = taxDocuments.filter(countedByItself);
  const withVat = new Set([...owed, ...fetched].filter((r) => (r.vatMinor ?? 0n) > 0n).map((r) => r.id));
  for (const d of alone) {
    const elsewhereMinor = creditedReceiptInvoice(d) ? 0n : paidOwedBy(money, paymentIdsOf(d), d.issuedAt, (id) => withVat.has(id));
    if (elsewhereMinor < d.grossMinor) outputRows.push(outputVatRowOfDocument(d, elsewhereMinor));
  }
  outputRows.push(...receiptNotes.map(outputVatRowOfCreditNote));
  // A credit on an Owed a document stands behind is one of its events; any other comes off on its date.
  const ownCredits = credits.filter((c) => !facts.has(c.receivable.id) && !into.has(c.receivable.id) && c.credit.vatMinor > 0n);

  const all: VatSources = { receivables: ungoverned, credits: ownCredits, bills, expenses, taxInvoiceIds, outputRows };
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
async function outputFactsOf(store: LedgerStore, organizationId: string, owed: readonly Pick<ReceivableRecord, 'id' | 'origin' | 'originId' | 'creditedMinor' | 'vatMinor' | 'grossMinor'>[], corrected: ReadonlyMap<string, string>, dayOf: (at: Date) => string): Promise<{ facts: Map<string, OutputFacts>; into: Map<string, string> }> {
  const receivables = [...new Map(owed.map((r) => [r.id, r])).values()];
  const out = new Map<string, OutputFacts>();
  if (receivables.length === 0) return { facts: out, into: new Map() };
  const receivableIds = receivables.map((r) => r.id);
  const used = paidMoneyOf(await store.payments.allocationHistory(organizationId, { receivableIds }), dayOf);
  // A corrected charge with a document of its own keeps counting by it.
  const direct = corrected.size ? await store.issuing.linkedDocuments(organizationId, { receivableIds: [...corrected.keys()], paymentIds: [], documentIds: [] }) : [];
  const documented = new Set(direct.flatMap((d) => [d.receivableId, d.shareReceivableId]));
  const into = new Map([...corrected].filter(([id]) => !documented.has(id)));
  const grossOf = new Map(receivables.map((r) => [r.id, r.grossMinor]));
  const money = onCorrected(used, into, (id) => grossOf.get(id) ?? 0n);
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
  const usesOf = new Map<string, PaidMoney[]>();
  for (const m of [...money.values()].flat()) usesOf.set(m.paymentId, [...(usesOf.get(m.paymentId) ?? []), m]);
  const creditsOf = new Map<string, OwedCredit[]>();
  for (const c of await store.receivables.creditsOn(organizationId, receivables.filter((r) => r.creditedMinor > 0n).map((r) => r.id))) {
    creditsOf.set(c.receivableId, [...(creditsOf.get(c.receivableId) ?? []), { id: c.id, on: c.effectiveDate, minor: c.amountMinor, vatMinor: c.vatMinor }]);
  }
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
        // MUT-2837: a receipt's own tax invoice bills the receipt and counts by itself: it is never this Owed's invoice.
        if (!row || documentsReceipt(row)) return [];
        const own = d.docType === 'TAX_INVOICE_RECEIPT' && countedByItself(row) ? row : d.docType === 'RECEIPT' ? rows.find((i) => documentsReceipt(i) && i.originalId === d.id && !unowned.get(i.id)?.credited) : undefined;
        const billsOwed = d.docType === 'TAX_INVOICE' || (d.docType === 'TAX_INVOICE_RECEIPT' && (row.receivableId === r.id || row.shareReceivableId === r.id || (r.origin === 'ISSUED_DOCUMENT' && r.originId === d.id)));
        const credited = unowned.get(d.id)?.credited;
        const paymentIds = [...new Set([...(row.paymentId ? [row.paymentId] : []), ...row.paymentLineIds])];
        // MUT-2835 (ADR-830): a receipt's rest counts on the date of the tax invoice issued for it, as a whole receipt's does.
        const restInvoice = d.docType === 'RECEIPT' ? rows.find((i) => i.docType === 'TAX_INVOICE' && i.receivableId === r.id && i.originalId === d.id) : undefined;
        // MUT-2841: on an Owed recorded without VAT such money counts through its own tax document alone.
        const counts = !own ? null : (r.vatMinor ?? 0n) > 0n ? new Map(paymentIds.flatMap((id) => [...countsThroughOwed(usesOf.get(id) ?? [], own.issuedAt)])) : new Map<PaidMoney, bigint>();
        return [{ docType: d.docType, documentDate: restInvoice && restInvoice.documentDate > row.documentDate ? restInvoice.documentDate : row.documentDate, issuedAt: row.issuedAt, ...(counts ? { counts } : {}), paymentIds, billsOwed, ...(credited ? { credited: { invoiceId: d.id, ...credited } } : {}) }];
      }),
      money: money.get(r.id) ?? [],
      credits: creditsOf.get(r.id) ?? [],
    });
  }
  // With no document behind the charge, it and its corrections keep counting on their posting date.
  return { facts: out, into: new Map([...into].filter(([, to]) => out.has(to))) };
}
