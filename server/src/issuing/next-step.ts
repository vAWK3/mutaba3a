/**
 * MUT-1957 (ADR-558, Basel 2026-12-14): every money-in answer ends with a next step, decided here and nowhere else.
 * Pure: the route reads the payment's due item (`documentsDue`, so it can never disagree with To issue), what the
 * request attempted, and the profile's settings, and hands them in. Clients render `next`; they do not decide.
 *
 * States: ISSUED (the document is in hand), OFFER (the document type to issue; Later is the other choice and is not a
 * call), WAITS (the place it waits: To issue, or Without document), NEEDS_CUSTOMER (ADR-558: money received asks for the
 * customer first; Skip only where the document type allows no customer) and NONE (the profile has no invoicing, or
 * nothing is due).
 */
import type { DocumentsPreference, DueItem, DueKind } from './documents-due.js';
import type { IssuedDocType } from './types.js';

export const NEXT_STEP_STATES = ['NONE', 'NEEDS_CUSTOMER', 'ISSUED', 'OFFER', 'WAITS'] as const;
export type NextStepState = (typeof NEXT_STEP_STATES)[number];
export const NEXT_STEP_PLACES = ['TO_ISSUE', 'WITHOUT_DOCUMENT'] as const;
export type NextStepPlace = (typeof NEXT_STEP_PLACES)[number];
export const NEXT_STEP_WHY = ['LATER', 'HELD', 'FAILED', 'SETUP_INCOMPLETE', 'OFFER_OFF', 'TAX_INVOICE_FIRST', 'NO_DOCUMENT', 'NOT_FOR_INVOICE', 'NOT_ISSUABLE', 'NO_CUSTOMER', 'PRIVATE_SALE'] as const;
export type NextStepWhy = (typeof NEXT_STEP_WHY)[number];

export interface NextStepOffer {
  docType: DueKind;
  /** The tax invoice a receipt pays, or the payment request a 320 settles. */
  appliesToDocumentId: string | null;
  /** The offer is for a document with no customer (the person pressed Skip): the issue request names it. */
  skipCustomer: boolean;
}

export interface NextStep<D = unknown> {
  state: NextStepState;
  /** ISSUED: the document. */
  document: D | null;
  /** OFFER: what to issue. */
  offers: NextStepOffer[];
  /** WAITS: where. */
  place: NextStepPlace | null;
  why: NextStepWhy | null;
  /** WAITS with HELD, FAILED or NOT_ISSUABLE: the raw refusal code, the one MUT-1952 maps to a message. */
  reason: string | null;
  /** NEEDS_CUSTOMER: whether Skip (a private sale) is allowed for what would be issued. */
  canSkip: boolean | null;
}

/** What the request did about the document. */
export type NextAttempt<D = unknown> =
  | { status: 'none' }
  | { status: 'not_requested' }
  | { status: 'issued'; document: D }
  | { status: 'held' | 'failed'; reason: string };

export interface NextStepInput<D = unknown> {
  /** False where invoicing is off for the profile, or the business issues its invoices elsewhere. */
  invoicing: boolean;
  customerId: string | null;
  /** The explicit Skip (private sale) the request carried. */
  skipCustomer: boolean;
  preference: DocumentsPreference;
  notForInvoice: boolean;
  /** The payment's due item from `documentsDue`; null when none is due. */
  due: Pick<DueItem, 'kind' | 'issuable' | 'reason' | 'appliesToDocumentId'> | null;
  /** Tax invoice first, and the Owed has no tax invoice yet: the tax invoice is what is due, not this payment's. */
  taxInvoiceFirstWaiting: boolean;
  attempt: NextAttempt<D>;
  /** The profile's "Offer to issue after saving"; off keeps the place but drops the button. */
  offerAfterSaving: boolean;
}

/**
 * ADR-558 point 2: Skip is offered only where the document type allows no customer. The issue rule (routes/issuing.ts,
 * `needs customer`): a receipt, or an invoice-receipt from a Received entry. A tax invoice, payment request or credit
 * note always has one.
 */
export function customerSkipAllowed(docType: IssuedDocType, fromReceived: boolean): boolean {
  return docType === 'RECEIPT' || (docType === 'TAX_INVOICE_RECEIPT' && fromReceived);
}

const base = (): NextStep<never> => ({ state: 'NONE', document: null, offers: [], place: null, why: null, reason: null, canSkip: null });
const waits = <D>(place: NextStepPlace, why: NextStepWhy, reason: string | null = null): NextStep<D> => ({ ...base(), state: 'WAITS', place, why, reason });

/** Money received with no customer: the document a Skip would issue (a Received's 320). */
const SKIPPED_OFFER: NextStepOffer = { docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null, skipCustomer: true };

export function nextStepAfterMoney<D>(input: NextStepInput<D>): NextStep<D> {
  if (!input.invoicing) return base();
  if (input.customerId === null) return noCustomer(input);
  if (input.attempt.status === 'issued') return { ...base(), state: 'ISSUED', document: input.attempt.document };
  if (input.notForInvoice) return waits('WITHOUT_DOCUMENT', 'NOT_FOR_INVOICE');
  if (input.attempt.status === 'held' || input.attempt.status === 'failed') {
    const { status, reason } = input.attempt;
    return waits('TO_ISSUE', status === 'held' ? 'HELD' : reason === 'ISSUING_SETUP_INCOMPLETE' ? 'SETUP_INCOMPLETE' : 'FAILED', reason);
  }
  if (!input.due) {
    if (input.preference === 'NO_DOCUMENT') return waits('WITHOUT_DOCUMENT', 'NO_DOCUMENT');
    return input.taxInvoiceFirstWaiting ? waits('TO_ISSUE', 'TAX_INVOICE_FIRST') : base();
  }
  if (!input.due.issuable) return waits('TO_ISSUE', 'NOT_ISSUABLE', input.due.reason ?? null);
  if (input.attempt.status === 'not_requested') return waits('TO_ISSUE', 'LATER');
  if (!input.offerAfterSaving) return waits('TO_ISSUE', 'OFFER_OFF');
  return { ...base(), state: 'OFFER', offers: [{ docType: input.due.kind, appliesToDocumentId: input.due.appliesToDocumentId ?? null, skipCustomer: false }] };
}

/** ADR-558: no customer means no document offer until the person chooses one, or presses Skip where the type allows. */
function noCustomer<D>(input: NextStepInput<D>): NextStep<D> {
  if (!input.skipCustomer) return { ...base(), state: 'NEEDS_CUSTOMER', canSkip: customerSkipAllowed(SKIPPED_OFFER.docType, true) };
  if (input.attempt.status === 'issued') return { ...base(), state: 'ISSUED', document: input.attempt.document };
  if (input.attempt.status === 'held' || input.attempt.status === 'failed') return waits('TO_ISSUE', input.attempt.status === 'held' ? 'HELD' : 'FAILED', input.attempt.reason);
  // MUT-1956 (S3b, ADR-705): a skipped sale is remembered as a private sale, so Later leaves it in To issue.
  if (!input.offerAfterSaving || input.attempt.status === 'not_requested') return waits('TO_ISSUE', 'PRIVATE_SALE');
  return { ...base(), state: 'OFFER', offers: [SKIPPED_OFFER] };
}

/** The document a step names: enough to show its number and open it. */
export interface NextStepDocument {
  id: string;
  docType: IssuedDocType;
  number: number;
  documentDate: string;
}
export const nextStepDocumentOf = (d: NextStepDocument): NextStepDocument => ({ id: d.id, docType: d.docType, number: d.number, documentDate: d.documentDate });

const NOT_DUE_REFUSALS: ReadonlySet<string> = new Set(['NOT_DUE', 'OTHER_CLIENT']);
const DUE_REASONS: ReadonlySet<string> = new Set(['NOT_ISSUABLE', 'CURRENCY_NOT_ILS', 'MIXED_ALLOCATION', 'RECORDED_ELSEWHERE', 'PAYMENT_REQUEST_PENDING', 'NEEDS_CUSTOMER']);

/**
 * Issue all's item (the money is already recorded): issued names the document, held and refused wait in To issue with the
 * refusal's own code (MUT-1952 maps it). An item that was never due (NOT_DUE, OTHER_CLIENT) has no step.
 */
export function nextStepAfterIssueItem(status: 'issued' | 'held' | 'refused', reason: string | null, document: NextStepDocument | null): NextStep<NextStepDocument> {
  if (status === 'issued' && document) return { ...base(), state: 'ISSUED', document: nextStepDocumentOf(document) };
  if (status === 'issued' || (reason !== null && NOT_DUE_REFUSALS.has(reason))) return base();
  if (status === 'held') return waits('TO_ISSUE', 'HELD', reason);
  if (reason === 'ISSUING_SETUP_INCOMPLETE') return waits('TO_ISSUE', 'SETUP_INCOMPLETE', reason);
  return waits('TO_ISSUE', reason !== null && DUE_REASONS.has(reason) ? 'NOT_ISSUABLE' : 'FAILED', reason);
}
