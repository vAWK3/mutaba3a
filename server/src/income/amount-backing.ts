import type { IsoDate } from '../dates.js';
import type { PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { dayBucketOf, outstandingOf } from '../summaries/compute.js';

/**
 * MUT-2027 (epic MUT-2025): on a business profile every income amount (an Owed, a Received) carries the documents that
 * stand behind it and a state derived from its money, never stored (ADR-496's rule: no backfill, nothing to drift).
 * Pure: the loader (`amount-backing-load.ts`) hands it the documents linked to a page's entries, which entries are on
 * To issue (ADR-270's `documentsDue`, the one source) and which have an invoice issued elsewhere (MUT-647). The words a
 * person reads are the clients' (glossary, MUT-2026); these are wire identifiers only.
 *
 * Roles follow the ledger-plan table (`issuing/ledger-plan.ts`): a 305 tax invoice and a 300 payment request BILL the
 * amount (the 300 with no tax event), a 320 invoice-receipt BILLS and PROVES_PAYMENT, a 400 receipt PROVES_PAYMENT, a
 * 330 credit note CREDITS. Any other type (MUT-1975's quote) has no role, so it never backs an amount: a quote never
 * posts an Owed and is never To collect.
 */
export const INCOME_BACKING_STATES = ['TO_COLLECT', 'PARTLY_COLLECTED', 'COLLECTED', 'CREDITED', 'WRITTEN_OFF', 'REVERSED'] as const;
export type IncomeBackingState = (typeof INCOME_BACKING_STATES)[number];
export const BACKING_ROLES = ['BILLS', 'PROVES_PAYMENT', 'CREDITS'] as const;
export type BackingRole = (typeof BACKING_ROLES)[number];
export const INCOME_AWAITING = ['TO_ISSUE', 'WITHOUT_DOCUMENT', 'ISSUED_ELSEWHERE'] as const;
export type IncomeAwaiting = (typeof INCOME_AWAITING)[number];

/** An issued document as the backing reads it: its links, never its lines. */
export interface LinkedDocument {
  id: string;
  docType: string;
  number: number;
  receivableId: string | null;
  paymentId: string | null;
  /** MUT-85 (ADR-372): a lump sum's per-entry document covers this Owed's share only. */
  shareReceivableId: string | null;
  /** A credit note's original, the 305 a receipt pays, the payment request a 320 or 400 refers to. */
  originalId: string | null;
  /** MUT-1481: the payments of a document's later payment lines. */
  paymentLineIds: readonly string[];
  /** A payment request cancelled by its own record (MUT-662 D18): it backs nothing. */
  cancelled: boolean;
}

export interface IncomeBackingFacts {
  /** Every document linked to the page's entries, the ones they refer to and the ones referring to them (one hop). */
  documents: readonly LinkedDocument[];
  /** Live allocations: an Owed's payments, a payment's Owed. */
  paymentsOf: ReadonlyMap<string, readonly string[]>;
  receivablesOf: ReadonlyMap<string, readonly string[]>;
  /** Entries (Owed or Received ids) with an item on To issue. */
  dueEntryIds: ReadonlySet<string>;
  /** Entries with a live invoice issued elsewhere attached (MUT-647). */
  externalEntryIds: ReadonlySet<string>;
  /** MUT-1296 (ADR-457): the business issues its invoices in another system. */
  issuesElsewhere: boolean;
  /** The profile's today, in its timezone. */
  today: IsoDate;
}

export interface BackingDocument {
  id: string;
  docType: string;
  number: number;
  roles: BackingRole[];
}

export interface IncomeBacking {
  state: IncomeBackingState;
  overdue: boolean;
  documents: BackingDocument[];
  awaiting: IncomeAwaiting | null;
}

export function rolesOf(docType: string): BackingRole[] {
  switch (docType) {
    case 'TAX_INVOICE':
    case 'PAYMENT_REQUEST':
      return ['BILLS'];
    case 'TAX_INVOICE_RECEIPT':
      return ['BILLS', 'PROVES_PAYMENT'];
    case 'RECEIPT':
      return ['PROVES_PAYMENT'];
    case 'CREDIT_NOTE':
      return ['CREDITS'];
    default:
      return [];
  }
}

/** The money state of an Owed: credits covering it win, then a write-off of the rest, then what was paid. */
export function receivableBackingState(r: Pick<ReceivableRecord, 'grossMinor' | 'paidMinor' | 'creditedMinor' | 'writtenOffMinor'>): IncomeBackingState {
  if (r.grossMinor > 0n && r.creditedMinor >= r.grossMinor) return 'CREDITED';
  if (outstandingOf(r) <= 0n) return (r.writtenOffMinor ?? 0n) > 0n ? 'WRITTEN_OFF' : 'COLLECTED';
  return r.paidMinor > 0n ? 'PARTLY_COLLECTED' : 'TO_COLLECT';
}

export function amountBackingOfReceivable(r: ReceivableRecord, facts: IncomeBackingFacts): IncomeBacking {
  const payments = new Set(facts.paymentsOf.get(r.id) ?? []);
  const direct = live(facts).filter(
    (d) =>
      d.receivableId === r.id ||
      d.shareReceivableId === r.id ||
      (r.origin === 'ISSUED_DOCUMENT' && d.id === r.originId) ||
      // The money documents of the payments that went to it (a lump sum's share document only for this Owed).
      ((d.shareReceivableId === null || d.shareReceivableId === r.id) && moneyOf(d).some((id) => payments.has(id)) && rolesOf(d.docType).includes('PROVES_PAYMENT')),
  );
  const documents = withReferring(facts, direct);
  return {
    state: receivableBackingState(r),
    overdue: dayBucketOf(r, facts.today) === 'overdue',
    documents,
    awaiting: documents.some((d) => d.roles.includes('BILLS')) ? null : awaitingOf(facts, r.id, r.notForInvoice),
  };
}

export function amountBackingOfPayment(p: PaymentRecord, facts: IncomeBackingFacts): IncomeBacking {
  const owed = new Set(facts.receivablesOf.get(p.id) ?? []);
  const docs = live(facts);
  const direct = docs.filter((d) => moneyOf(d).includes(p.id));
  // The bill of the Owed it paid (its 305 or payment request), so the Received names what it settles.
  const bills = docs.filter((d) => d.receivableId !== null && owed.has(d.receivableId) && (d.docType === 'TAX_INVOICE' || d.docType === 'PAYMENT_REQUEST'));
  const documents = withReferred(facts, uniqueById([...direct, ...bills]));
  return {
    state: p.status === 'REVERSED' ? 'REVERSED' : 'COLLECTED',
    overdue: false,
    documents,
    awaiting: documents.some((d) => d.roles.includes('PROVES_PAYMENT')) ? null : awaitingOf(facts, p.id, p.notForInvoice),
  };
}

function live(facts: IncomeBackingFacts): LinkedDocument[] {
  return facts.documents.filter((d) => !d.cancelled && rolesOf(d.docType).length > 0);
}

function moneyOf(d: LinkedDocument): string[] {
  return [...(d.paymentId ? [d.paymentId] : []), ...d.paymentLineIds];
}

/**
 * The direct documents plus those that refer to them: credit notes on them, receipts paying them, 320s on a request. Not
 * the tax invoice for the rest of a receipt that paid this Owed too (MUT-2835): that one bills an Owed of its own.
 */
function withReferring(facts: IncomeBackingFacts, direct: readonly LinkedDocument[]): BackingDocument[] {
  const billsAnother = (d: LinkedDocument) => d.docType === 'TAX_INVOICE' && d.receivableId !== null;
  const ids = new Set(direct.map((d) => d.id));
  return toBacking(uniqueById([...direct, ...live(facts).filter((d) => d.originalId !== null && ids.has(d.originalId) && !billsAnother(d))]));
}

/** The direct documents plus the ones they refer to (the 305 a receipt pays, the request a 320 settles). */
function withReferred(facts: IncomeBackingFacts, direct: readonly LinkedDocument[]): BackingDocument[] {
  const referred = new Set(direct.flatMap((d) => (d.originalId && d.docType !== 'CREDIT_NOTE' ? [d.originalId] : [])));
  return toBacking(uniqueById([...direct, ...live(facts).filter((d) => referred.has(d.id))]));
}

function awaitingOf(facts: IncomeBackingFacts, entryId: string, notForInvoice: boolean): IncomeAwaiting | null {
  if (notForInvoice) return 'WITHOUT_DOCUMENT';
  if (facts.issuesElsewhere || facts.externalEntryIds.has(entryId)) return 'ISSUED_ELSEWHERE';
  return facts.dueEntryIds.has(entryId) ? 'TO_ISSUE' : null;
}

function uniqueById(docs: readonly LinkedDocument[]): LinkedDocument[] {
  return [...new Map(docs.map((d) => [d.id, d])).values()];
}

const TYPE_ORDER = ['PAYMENT_REQUEST', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE'];

/** Bills first, then money documents, then credits; by number within a type. */
function toBacking(docs: readonly LinkedDocument[]): BackingDocument[] {
  return [...docs]
    .sort((a, b) => TYPE_ORDER.indexOf(a.docType) - TYPE_ORDER.indexOf(b.docType) || a.number - b.number)
    .map((d) => ({ id: d.id, docType: d.docType, number: d.number, roles: rolesOf(d.docType) }));
}
