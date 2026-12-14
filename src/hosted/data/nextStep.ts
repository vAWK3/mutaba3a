import type { NextStep } from '../api/client';
import { GENERIC, ISSUE_REFUSAL_KEYS } from './issueRefusals';

/**
 * MUT-1957 (ADR-558, option B): what the result card shows after money was recorded. The server decides (`next` on every
 * money-in answer); the portal renders it and never re-derives it. This file is the pure part: which card, which line,
 * which key, where the link goes, what the analytics say.
 */

/** The money-in action that ended in the card (the contract's `path`). */
export type MoneyPath = 'settle' | 'settle_many' | 'apply' | 'received' | 'cheque' | 'issue_all';

/** NONE (and no `next` at all: invoicing off, signed out, an older server) shows no card: today's confirmation only. */
export type NextStepCardKind = 'issued' | 'offer' | 'waits' | 'needs_customer';

export function nextStepCardKind(next: NextStep | null | undefined): NextStepCardKind | null {
  switch (next?.state) {
    case 'ISSUED':
      return next.document ? 'issued' : null;
    case 'OFFER':
      return next.offers.length > 0 ? 'offer' : null;
    case 'WAITS':
      return next.place ? 'waits' : null;
    case 'NEEDS_CUSTOMER':
      return 'needs_customer';
    default:
      return null;
  }
}

/** Where a WAITS money waits; the link's text is the place's name (To issue, Without document). */
export type NextStepPlace = NonNullable<NextStep['place']>;

/** The profile's page for a place: To issue is Income's own view, Without document is the Documents view's bucket. */
export function placeLocation(profileId: string, place: NextStepPlace): { to: string; search: Record<string, string> } {
  return place === 'TO_ISSUE'
    ? { to: `/p/${profileId}/documents/to-issue`, search: {} }
    : { to: `/p/${profileId}/documents/issued`, search: { withoutDocument: '1' } };
}

/** The line a WAITS names: the place and, for the tax invoice first, what is waiting there. */
export function waitsLineKey(next: NextStep): string {
  if (next.place === 'WITHOUT_DOCUMENT') return 'hosted.nextStep.keptWithout';
  return next.why === 'TAX_INVOICE_FIRST' ? 'hosted.nextStep.taxInvoiceWaits' : 'hosted.settleClient.doc.held';
}

/**
 * The second line of a WAITS that was refused or held: MUT-1952's message for the raw code when it has one, else the
 * existing held or failed line. No refusal copy is invented here. A WAITS that was only never asked for (Later, the
 * offer setting off, the setup unfinished, no document) has none.
 */
export function waitsReasonKey(next: NextStep, has: (key: string) => boolean): string | null {
  const { why, reason } = next;
  if (why !== 'HELD' && why !== 'FAILED' && why !== 'NOT_ISSUABLE' && why !== 'SETUP_INCOMPLETE') return null;
  const mapped = reason ? ISSUE_REFUSAL_KEYS[reason] : undefined;
  if (mapped && mapped !== GENERIC) return mapped;
  if (why === 'NOT_ISSUABLE') {
    const dueKey = reason ? `hosted.documentsDue.reasons.${reason}` : null;
    return dueKey && has(dueKey) ? dueKey : null;
  }
  if (why === 'SETUP_INCOMPLETE') return 'hosted.issue.refusals.ISSUING_SETUP_INCOMPLETE';
  return why === 'HELD' ? 'hosted.settle.issue.held' : 'hosted.settle.issue.failed';
}

/** The offer button's label: the approved document names (a tax invoice and a payment request keep the issue drawer's own). */
export function offerLabelKey(docType: string): string {
  return `hosted.issue.offer.${docType}`;
}

/** The server's `docType` and enums as the contract's lowercase values. */
const lower = (value: string): string => value.toLowerCase();

const DOC_TYPES = new Set(['tax_invoice_receipt', 'receipt', 'tax_invoice', 'payment_request']);
const PREFERENCES = new Set(['on_payment', 'payment_request_first', 'tax_invoice_first', 'no_document']);

type Props = Record<string, string | boolean>;

/** `income_recorded`'s `next_state`: the API's answer, when there is one. */
export function nextStateOf(next: NextStep | null | undefined): Props {
  return next ? { next_state: lower(next.state) } : {};
}

/** `money_next_step_shown`: closed lists only; never an amount, a name, a number or an id. */
export function shownProps(next: NextStep, path: MoneyPath, currency: string, preference: string | null | undefined): Props {
  const kind = nextStepCardKind(next);
  const docType = next.state === 'ISSUED' ? next.document?.docType : next.offers[0]?.docType;
  return {
    path,
    state: kind ?? lower(next.state),
    ...(next.state === 'WAITS' && next.place ? { place: lower(next.place) } : {}),
    ...(next.state === 'WAITS' && next.why ? { why: lower(next.why) } : {}),
    ...(docType && DOC_TYPES.has(lower(docType)) ? { doc_type: lower(docType) } : {}),
    ...(preference && PREFERENCES.has(lower(preference)) ? { preference: lower(preference) } : {}),
    currency,
  };
}

export type NextStepAction = 'issue' | 'later' | 'open_place' | 'choose_customer' | 'skip_customer';

/** `money_next_step_acted`. */
export function actedProps(action: NextStepAction, path: MoneyPath, docType: string | null, preference: string | null | undefined): Props {
  return {
    action,
    path,
    ...(action === 'issue' && docType && DOC_TYPES.has(lower(docType)) ? { doc_type: lower(docType) } : {}),
    ...(preference && PREFERENCES.has(lower(preference)) ? { preference: lower(preference) } : {}),
  };
}

/**
 * An OFFER's Issue for a recorded payment (settle paths) goes through Issue all's call; its answer for the one item is the
 * card's next state: ISSUED with the document, or WAITS in To issue with the refusal's own code. The server's `next` wins;
 * the fallback only covers an older answer without one.
 */
export function nextOfIssueResult(item: { status: 'issued' | 'held' | 'refused'; reason: string | null; document: { id: string; docType: string; number: number; documentDate: string } | null; next?: NextStep | null } | undefined): NextStep {
  if (item?.next) return item.next;
  const waits = (why: 'HELD' | 'FAILED', reason: string | null): NextStep => ({ state: 'WAITS', document: null, offers: [], place: 'TO_ISSUE', why, reason, canSkip: null });
  if (item?.status === 'issued' && item.document) {
    return { state: 'ISSUED', document: item.document as NonNullable<NextStep['document']>, offers: [], place: null, why: null, reason: null, canSkip: null };
  }
  return waits(item?.status === 'held' ? 'HELD' : 'FAILED', item?.reason ?? null);
}
