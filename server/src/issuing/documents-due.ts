/**
 * MUT-660 (ADR-270): the documents each income entry is due, derived — never stored — from the client's documents
 * preference and what is already issued (MUT-568) or attached (MUT-647). Pure: the store hands it the rows, and the
 * count, the To issue list, Issue all and (later) MUT-661's offer all read this one function.
 */
import type { IsoDate } from '../dates.js';
import type { JurisdictionPack } from '../jurisdictions/index.js';
import type { DealerType } from './types.js';

export const DOCUMENTS_PREFERENCES = ['TAX_INVOICE_FIRST', 'PAYMENT_REQUEST_FIRST', 'ON_PAYMENT', 'NO_DOCUMENT'] as const;
export type DocumentsPreference = (typeof DOCUMENTS_PREFERENCES)[number];
/** The profile default for a client with no preference. (Money received with no client is due nothing: ADR-558 replaced MUT-660 N1.) */
export const DEFAULT_DOCUMENTS_PREFERENCE: DocumentsPreference = 'ON_PAYMENT';

export type DueKind = 'TAX_INVOICE' | 'PAYMENT_REQUEST' | 'RECEIPT' | 'TAX_INVOICE_RECEIPT';
/**
 * Why a due item can't be issued in MTB3A; it can still be attached (MUT-647) or marked not for invoice.
 * PAYMENT_REQUEST_PENDING is no longer produced (MUT-662 issues payment requests); old clients keep reading it.
 */
export type DueReason = 'PAYMENT_REQUEST_PENDING' | 'CURRENCY_NOT_ILS' | 'MIXED_ALLOCATION' | 'RECORDED_ELSEWHERE' | 'NEEDS_CUSTOMER';

export interface DueReceivableInput {
  id: string;
  number: string;
  customerId: string;
  origin: 'INSTALLMENT' | 'RETAINER_CHARGE' | 'ADJUSTMENT' | 'ISSUED_DOCUMENT';
  currency: string;
  grossMinor: bigint;
  paidMinor: bigint;
  creditedMinor: bigint;
  /** MUT-1662 (ADR-537): the unpaid rest the person wrote off; an Owed that carries one is settled. */
  writtenOffMinor?: bigint;
  postingDate: IsoDate;
  notForInvoice: boolean;
  deleted: boolean;
  /**
   * A tax invoice or invoice-receipt is linked to it (`IssuedDocument.receivableId`), or (MUT-2195, ADR-642) a live tax
   * invoice bills its payment request's open amount (`shareReceivableId`): its payments are then receipts for that one.
   */
  documented: boolean;
  /** The linked tax invoice (305) a receipt can apply to. */
  taxInvoiceId: string | null;
  /** MUT-662: the live (uncancelled) payment request linked to it; its payments are due a document that refers to it. */
  paymentRequestId: string | null;
  /** A live invoice issued elsewhere is attached to it (MUT-647, OWED). */
  externalInvoice: boolean;
}

export interface DuePaymentInput {
  id: string;
  number: string;
  customerId: string | null;
  origin: 'INTEGRATION' | 'CAPTURE' | 'ISSUED_DOCUMENT';
  status: 'POSTED' | 'REVERSED';
  currency: string;
  amountMinor: bigint;
  receivedOn: IsoDate;
  notForInvoice: boolean;
  /** MUT-481: a receipt issued elsewhere; it settles a receipt only. */
  receiptNumber: string | null;
  /** MUT-1956 (S3b, ADR-705): the person pressed Skip (a private sale) for this Received with no client. */
  privateSale?: boolean;
  /**
   * A document for the whole payment is linked to it, or to the payment it corrected (`IssuedDocument.paymentId` with no
   * `shareReceivableId`).
   */
  documented: boolean;
  /** MUT-85 (ADR-372): the Owed whose share of this lump sum already has its own document (`shareReceivableId`). */
  documentedShares?: readonly string[];
  /** A live invoice issued elsewhere is attached to it (MUT-647, RECEIVED). */
  externalInvoice: boolean;
  /** Live allocations only (`releasedAt` null). */
  allocations: ReadonlyArray<{ receivableId: string; amountMinor: bigint }>;
  /** What is not free: applied, or given back to the client by a credit note. */
  allocatedMinor?: bigint;
}

export interface DocumentsDueInput {
  dealerType: DealerType | null;
  defaultPreference: DocumentsPreference;
  /** customerId → its own preference (null follows the profile default). */
  preferences: ReadonlyMap<string, DocumentsPreference | null>;
  receivables: readonly DueReceivableInput[];
  payments: readonly DuePaymentInput[];
  /**
   * MUT-1296 (ADR-457): the business issues its invoices in another system, so every entry counts as documented there
   * and nothing is due. The rows still come (the not-for-invoice view and the allocation check read them).
   */
  issuesElsewhere?: boolean;
}

export interface DueItem {
  kind: DueKind;
  entry: { kind: 'receivable' | 'payment'; id: string; number: string };
  customerId: string | null;
  amountMinor: bigint;
  currency: string;
  date: IsoDate;
  issuable: boolean;
  reason?: DueReason;
  /** The tax invoice a receipt pays, or the payment request a 320 or 400 settles (MUT-662). */
  appliesToDocumentId?: string;
  /** Issue it linked to the entry with no posting: the entry's money stays as recorded. */
  linkOnly: boolean;
  /** MUT-2828: the payment paid nothing yet, so the document it applies to does not count it until this is issued. */
  unapplied?: boolean;
  /** MUT-85 (ADR-372): a lump sum's per-entry document: the Owed whose share of the Received this item is. */
  shareOf?: string;
  /** MUT-1956 (S3b): a private sale (Skip already pressed): issuable with no customer, issued with `skipCustomer`. */
  privateSale?: boolean;
}

/** The input plus the issuer's pack (MUT-741): only the currencies it issues in are asked. */
type DueContext = DocumentsDueInput & { pack: Pick<JurisdictionPack, 'currency'>; /** MUT-2828: payment id to the owed tax invoice it goes to. */ onInvoice: ReadonlyMap<string, string> };

type Share = { receivable: DueReceivableInput | undefined; amountMinor: bigint };

export function preferenceOf(input: Pick<DocumentsDueInput, 'defaultPreference' | 'preferences'>, customerId: string | null): DocumentsPreference {
  if (!customerId) return DEFAULT_DOCUMENTS_PREFERENCE;
  return input.preferences.get(customerId) ?? input.defaultPreference;
}

export function documentsDue(base: DocumentsDueInput, pack: Pick<JurisdictionPack, 'currency'>): DueItem[] {
  // MUT-1296 (ADR-457): the business issues elsewhere, so every entry counts as documented there: nothing is due.
  if (base.issuesElsewhere) return [];
  const input: DueContext = { ...base, pack, onInvoice: moneyOnInvoices(base) };
  const byId = new Map(input.receivables.map((r) => [r.id, r]));
  const exempt = input.dealerType === 'EXEMPT';
  const items = [
    ...(exempt ? [] : input.receivables.flatMap((r) => receivableDue(input, r))),
    ...input.payments.flatMap((p) => byEntry(p).flatMap(({ part, shareOf }) => (exempt ? exemptPaymentDue(input, part, byId) : paymentDue(input, part, byId)).map((item) => (shareOf ? { ...item, shareOf } : item)))),
    ...input.payments.flatMap((p) => customerlessDue(input, p)),
  ];
  return items.sort(byClientThenDate);
}

/**
 * MUT-85 (ADR-372): a lump sum — a person's captured Received paying two or more Owed entries with all of its money —
 * is due one document per entry, each for that entry's share. Anything else is due documents as one payment.
 */
export function splitsByEntry(p: { origin: string; amountMinor: bigint; allocations: ReadonlyArray<{ amountMinor: bigint }> }): boolean {
  return p.origin === 'CAPTURE' && p.allocations.length >= 2 && p.allocations.reduce((sum, a) => sum + a.amountMinor, 0n) === p.amountMinor;
}

/**
 * The payment as one, or (a lump sum) each share not yet documented as a payment of its own with that one allocation.
 * Once a share has its document the payment stays in shares, even if an allocation is later released (MUT-444), so it
 * is never also due a document for the whole.
 */
function byEntry(p: DuePaymentInput): Array<{ part: DuePaymentInput; shareOf: string | null }> {
  if (!splitsByEntry(p) && !p.documentedShares?.length) return [{ part: p, shareOf: null }];
  return p.allocations
    .filter((a) => !(p.documentedShares ?? []).includes(a.receivableId))
    .map((a) => ({ part: { ...p, amountMinor: a.amountMinor, allocations: [a], documentedShares: [] }, shareOf: a.receivableId }));
}

/** Items dated before today minus `months` (0 = no filter). A month end clamps (31 May − 3 months = 28 Feb). */
export function olderThan<T extends Pick<DueItem, 'date'>>(items: readonly T[], months: number, today: IsoDate): T[] {
  if (!months) return [...items];
  const cutoff = monthsBefore(today, months);
  return items.filter((i) => i.date < cutoff);
}

export function monthsBefore(today: IsoDate, months: number): IsoDate {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) - months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

/** MUT-2390 (ADR-537): won't be paid, so no document is due on the Owed itself; what was paid on it before is due its own. */
function writtenOff(r: DueReceivableInput): boolean {
  return (r.writtenOffMinor ?? 0n) > 0n;
}

function receivableDue(input: DueContext, r: DueReceivableInput): DueItem[] {
  // MUT-662: an Owed with a live payment request has had its document; its payments are due theirs.
  if (r.deleted || r.notForInvoice || r.origin === 'ISSUED_DOCUMENT' || r.documented || r.paymentRequestId || r.externalInvoice || writtenOff(r)) return [];
  const amountMinor = r.grossMinor - r.creditedMinor;
  if (amountMinor <= 0n) return [];
  const preference = preferenceOf(input, r.customerId);
  if (preference !== 'TAX_INVOICE_FIRST' && preference !== 'PAYMENT_REQUEST_FIRST') return [];
  const kind: DueKind = preference === 'TAX_INVOICE_FIRST' ? 'TAX_INVOICE' : 'PAYMENT_REQUEST';
  const reason = currencyReason(input, r.currency);
  return [{
    kind,
    entry: { kind: 'receivable', id: r.id, number: r.number },
    customerId: r.customerId,
    amountMinor,
    currency: r.currency,
    date: r.postingDate,
    // An ADJUSTMENT Owed is taken over by its tax invoice (MUT-648's path); an agreement's charge, or a credited one,
    // keeps its money and gets the document linked to it. A payment request is always linked (MUT-662).
    linkOnly: kind === 'PAYMENT_REQUEST' || r.origin !== 'ADJUSTMENT' || r.creditedMinor > 0n,
    ...outcome(reason),
  }];
}

/**
 * MUT-1957 (ADR-558, overrides MUT-660 N1): money received with no customer is never issued from this derived list. A
 * document with no customer happens only after an explicit Skip, on the request that issues it (`skipCustomer`).
 */
function openEntry(p: DuePaymentInput): boolean {
  return p.status === 'POSTED' && p.origin !== 'ISSUED_DOCUMENT' && !p.notForInvoice && !p.documented && !p.externalInvoice;
}

function counted(p: DuePaymentInput): boolean {
  return p.customerId !== null && openEntry(p);
}

/**
 * MUT-1956 (S3a): an open Received the person recorded (CAPTURE) with no customer still waits in To issue, as one item
 * that can't be issued as it stands (reason NEEDS_CUSTOMER): the person chooses a customer (or presses Skip) in the issue
 * form, and Issue all never takes it. S3b (ADR-705, Basel 2026-12-19): once Skip was pressed (`privateSale`), it is a
 * private sale: issuable with no customer, Issue all included, issued with `skipCustomer`. The kind is what a Received
 * takes: an exempt dealer's receipt, else an invoice-receipt.
 */
function customerlessDue(input: DueContext, p: DuePaymentInput): DueItem[] {
  if (p.customerId !== null || p.origin !== 'CAPTURE' || !openEntry(p) || p.receiptNumber || p.allocations.length > 0) return [];
  const kind: DueKind = input.dealerType === 'EXEMPT' ? 'RECEIPT' : 'TAX_INVOICE_RECEIPT';
  const currency = currencyReason(input, p.currency);
  if (p.privateSale) return [{ ...paymentItem(p, kind, p.amountMinor, true, currency), privateSale: true }];
  return [paymentItem(p, kind, p.amountMinor, true, currency ?? 'NEEDS_CUSTOMER')];
}

function exemptPaymentDue(input: DueContext, p: DuePaymentInput, byId: ReadonlyMap<string, DueReceivableInput>): DueItem[] {
  if (!counted(p) || p.receiptNumber || preferenceOf(input, p.customerId) === 'NO_DOCUMENT') return [];
  const requested = requestOf(p, byId);
  return [{ ...paymentItem(p, 'RECEIPT', p.amountMinor, p.allocations.length > 0, paymentReason(input, p)), ...(requested ? { appliesToDocumentId: requested } : {}) }];
}

/** MUT-662: the live payment request a payment settles, when all of it went to that request's Owed. */
function requestOf(p: DuePaymentInput, byId: ReadonlyMap<string, DueReceivableInput>): string | null {
  if (p.allocations.length !== 1) return null;
  const r = byId.get(p.allocations[0]!.receivableId);
  return r && !r.documented && !r.externalInvoice ? r.paymentRequestId : null;
}

function paymentDue(input: DueContext, p: DuePaymentInput, byId: ReadonlyMap<string, DueReceivableInput>): DueItem[] {
  if (!counted(p)) return [];
  if (p.allocations.length === 0) return unallocatedDue(input, p);
  // MUT-662: a payment on a payment request's Owed gets an invoice-receipt that refers to the request, linked only.
  const requested = requestOf(p, byId);
  if (requested && !excludedShare(input, { receivable: byId.get(p.allocations[0]!.receivableId), amountMinor: p.amountMinor })) {
    return [{ ...paymentItem(p, 'TAX_INVOICE_RECEIPT', p.amountMinor, true, paymentReason(input, p)), appliesToDocumentId: requested }];
  }
  const shares: Share[] = p.allocations.map((a) => ({ receivable: byId.get(a.receivableId), amountMinor: a.amountMinor }));
  const live = shares.filter((s) => !excludedShare(input, s));
  if (live.length === 0) return [];
  const liveMinor = live.reduce((sum, s) => sum + s.amountMinor, 0n);
  const waiting = live.filter((s) => awaitsTaxInvoice(input, s));
  const invoiced = live.filter((s) => s.receivable?.documented || s.receivable?.externalInvoice);
  if (waiting.length === live.length) return [];
  const mixed = live.length !== shares.length || waiting.length > 0 || (invoiced.length > 0 && invoiced.length < live.length);
  if (mixed) return [paymentItem(p, invoiced.length > 0 ? 'RECEIPT' : 'TAX_INVOICE_RECEIPT', liveMinor, true, 'MIXED_ALLOCATION')];
  if (invoiced.length === live.length) {
    if (p.receiptNumber) return [];
    const only = live.length === 1 ? live[0]?.receivable?.taxInvoiceId : null;
    return [{ ...paymentItem(p, 'RECEIPT', p.amountMinor, true, paymentReason(input, p)), ...(only ? { appliesToDocumentId: only } : {}) }];
  }
  return [paymentItem(p, 'TAX_INVOICE_RECEIPT', p.amountMinor, true, paymentReason(input, p))];
}

function unallocatedDue(input: DueContext, p: DuePaymentInput): DueItem[] {
  if (preferenceOf(input, p.customerId) === 'NO_DOCUMENT') return [];
  // A credit note gave all of it back to the client (its allocation is released, its money is not free): no sale is left.
  if ((p.allocatedMinor ?? 0n) >= p.amountMinor) return [];
  const taxInvoiceId = input.onInvoice.get(p.id);
  // Its invoice is issued already, so it is due a receipt there, never a second tax document for the same sale.
  if (taxInvoiceId && p.receiptNumber) return [];
  if (taxInvoiceId) return [{ ...paymentItem(p, 'RECEIPT', p.amountMinor, false, paymentReason(input, p)), appliesToDocumentId: taxInvoiceId, unapplied: true }];
  // An invoice-receipt can't post an Owed, so it is linked (fromEntryMode). A payment with no customer never gets here (`counted`, ADR-558).
  return [paymentItem(p, 'TAX_INVOICE_RECEIPT', p.amountMinor, !p.customerId, paymentReason(input, p))];
}

/**
 * MUT-2828: which owed tax invoice each unapplied payment goes to, whatever the client's preference: first the payments
 * an invoice owes to the cent, then the rest on the oldest invoice that still covers them. Oldest payment first, each
 * counting what those before it take. Money no invoice covers stays its own sale: only a person can say (MUT-2829).
 */
function moneyOnInvoices(input: DocumentsDueInput): Map<string, string> {
  const open = input.receivables
    .filter((r) => r.taxInvoiceId && !r.deleted && !writtenOff(r))
    .map((r) => ({ customerId: r.customerId, currency: r.currency, taxInvoiceId: r.taxInvoiceId!, postingDate: r.postingDate, leftMinor: r.grossMinor - r.paidMinor - r.creditedMinor }))
    .sort((a, b) => a.postingDate.localeCompare(b.postingDate));
  const waiting = input.payments
    .filter((p) => counted(p) && p.allocations.length === 0 && !p.allocatedMinor && preferenceOf(input, p.customerId) !== 'NO_DOCUMENT')
    .sort((a, b) => a.receivedOn.localeCompare(b.receivedOn) || a.id.localeCompare(b.id));
  const out = new Map<string, string>();
  const place = (fits: (leftMinor: bigint, amountMinor: bigint) => boolean) => {
    for (const p of waiting) {
      if (out.has(p.id)) continue;
      const invoice = open.find((r) => r.customerId === p.customerId && r.currency === p.currency && fits(r.leftMinor, p.amountMinor));
      if (!invoice) continue;
      invoice.leftMinor -= p.amountMinor;
      out.set(p.id, invoice.taxInvoiceId);
    }
  };
  place((left, amount) => left === amount);
  place((left, amount) => left >= amount);
  return out;
}

function excludedShare(input: DocumentsDueInput, s: Share): boolean {
  if (!s.receivable) return false;
  return s.receivable.notForInvoice || preferenceOf(input, s.receivable.customerId) === 'NO_DOCUMENT';
}

/** Tax invoice first, and the Owed has no invoice yet: the Owed's tax invoice is due, not this share (no double invoicing). A written-off Owed is due none (MUT-2390), so its share waits for nothing. */
function awaitsTaxInvoice(input: DocumentsDueInput, s: Share): boolean {
  const r = s.receivable;
  return !!r && !r.documented && !r.externalInvoice && !writtenOff(r) && preferenceOf(input, r.customerId) === 'TAX_INVOICE_FIRST';
}

function paymentItem(p: DuePaymentInput, kind: DueKind, amountMinor: bigint, linkOnly: boolean, reason: DueReason | null): DueItem {
  return {
    kind,
    entry: { kind: 'payment', id: p.id, number: p.number },
    customerId: p.customerId,
    amountMinor,
    currency: p.currency,
    date: p.receivedOn,
    // MUT-668: money an app recorded (INTEGRATION) is only ever linked to its document, never taken over.
    linkOnly: linkOnly || p.origin === 'INTEGRATION',
    ...outcome(reason),
  };
}

function paymentReason(input: DueContext, p: DuePaymentInput): DueReason | null {
  return currencyReason(input, p.currency) ?? (p.origin === 'CAPTURE' || p.origin === 'INTEGRATION' ? null : 'RECORDED_ELSEWHERE');
}

/**
 * MUT-667 (T11): `pack.currency.issuing` is widened by the owner's `issuing_foreign_currency` gate (issuer-pack.ts), so a
 * USD, EUR or JOD entry is issuable while it is on. `CURRENCY_NOT_ILS` stays in the API (installed phones parse it): it is
 * what a currency the pack can't issue in answers (the gate off, or a retired Gulf currency, ADR-166).
 */
function currencyReason(input: DueContext, currency: string): DueReason | null {
  return input.pack.currency.issuing.includes(currency) ? null : 'CURRENCY_NOT_ILS';
}

function outcome(reason: DueReason | null): Pick<DueItem, 'issuable' | 'reason'> {
  return reason ? { issuable: false, reason } : { issuable: true };
}

function byClientThenDate(a: DueItem, b: DueItem): number {
  if (a.customerId !== b.customerId) {
    if (a.customerId === null) return 1;
    if (b.customerId === null) return -1;
    return a.customerId.localeCompare(b.customerId);
  }
  return a.date.localeCompare(b.date) || a.entry.id.localeCompare(b.entry.id);  // a lump sum's shares keep their allocation order (a stable sort)
}
