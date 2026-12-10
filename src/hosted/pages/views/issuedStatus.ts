import type { IssuedDocument } from '../../api/client';

/**
 * MUT-1589: what the issued document's status line and Delivery fact say, from MUT-1605's fields only. Pure: no
 * arithmetic beyond counting overdue days, so the words stay testable and the phone mirrors the same table.
 */
export type ChipKey = 'UNPAID' | 'PARTLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED' | 'CANCELLED_BY_CREDIT_NOTE' | 'CREDIT_NOTE';
export type ChipTone = 'unpaid' | 'overdue' | 'paid' | 'neutral';

export interface StatusLine {
  chip: { key: ChipKey; tone: ChipTone; days: number | null };
  /** What is still owed, and the gross it is "of" while partly paid; null when nothing is owed. */
  owed: { amount: string; of: string | null } | null;
  due: string | null;
}

export interface DeliveryFact {
  state: 'SENT' | 'SHARED' | 'NOT_SENT';
  at: string | null;
  to: string | null;
  /** MUT-1435: what the mail provider says of the latest send; BOUNCED reads "Bounced", DELIVERED "Delivered". */
  emailState: IssuedDocument['delivery']['emailState'];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `due` to `today` (both YYYY-MM-DD), at least 1 once past. */
export function daysOverdue(due: string, today: string): number {
  return Math.max(1, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / DAY_MS));
}

export function statusOf(doc: Pick<IssuedDocument, 'docType' | 'settlement' | 'outstanding' | 'gross' | 'dueDate' | 'overdue' | 'paymentRequest'>, today: string): StatusLine {
  const { settlement } = doc;
  const owing = (settlement === 'OPEN' || settlement === 'PARTLY_PAID') && doc.outstanding !== null && doc.outstanding !== '0.00';
  const owed = owing ? { amount: doc.outstanding!, of: settlement === 'PARTLY_PAID' ? doc.gross : null } : null;
  const due = owing ? doc.dueDate : null;
  if (doc.docType === 'CREDIT_NOTE') return { chip: { key: 'CREDIT_NOTE', tone: 'neutral', days: null }, owed: null, due: null };
  if (settlement === 'CANCELLED') {
    const request = doc.docType === 'PAYMENT_REQUEST' || doc.paymentRequest?.status === 'CANCELLED';
    return { chip: { key: request ? 'CANCELLED' : 'CANCELLED_BY_CREDIT_NOTE', tone: 'neutral', days: null }, owed: null, due: null };
  }
  if (owing && doc.overdue && doc.dueDate) return { chip: { key: 'OVERDUE', tone: 'overdue', days: daysOverdue(doc.dueDate, today) }, owed, due };
  if (settlement === 'PARTLY_PAID') return { chip: { key: 'PARTLY_PAID', tone: 'neutral', days: null }, owed, due };
  if (settlement === 'OPEN') return { chip: { key: 'UNPAID', tone: 'unpaid', days: null }, owed, due };
  return { chip: { key: 'PAID', tone: 'paid', days: null }, owed: null, due: null };
}

/**
 * The Delivery fact: Sent and Shared always; "Not sent" only while MTB3A can send (`canSend`: DOCUMENT_SEND on and the
 * person may issue), else no row (a phone share is the only way out, so "not sent" would mislead).
 */
export function deliveryOf(doc: Pick<IssuedDocument, 'delivery'>, canSend: boolean): DeliveryFact | null {
  const { state, at, to, emailState } = doc.delivery;
  if (state === 'NOT_SENT') return emailState === 'BOUNCED' ? { state, at: null, to: null, emailState } : canSend ? { state, at: null, to: null, emailState } : null;
  return { state, at, to, emailState };
}
