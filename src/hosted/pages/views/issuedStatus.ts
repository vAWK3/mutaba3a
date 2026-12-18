import type { IssuedDocument } from '../../api/client';

/**
 * MUT-1589: what the issued document's status line and Delivery fact say, from MUT-1605's fields only. Pure: no
 * arithmetic beyond counting overdue days, so the words stay testable and the phone mirrors the same table.
 */
export type ChipKey = 'NOTE' | 'UNPAID' | 'PARTLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED' | 'CANCELLED_BY_CREDIT_NOTE' | 'CREDIT_NOTE' | QuoteChipKey;
/** MUT-1975: a quote's states (Open, Partly converted, Converted, Expired, Cancelled). */
export type QuoteChipKey = 'QUOTE_OPEN' | 'QUOTE_PARTLY' | 'QUOTE_CONVERTED' | 'QUOTE_EXPIRED' | 'QUOTE_CANCELLED';
/** `plain` is no chip at all: muted words (an open quote's "Until …"); `warning` is an expired quote. */
export type ChipTone = 'unpaid' | 'overdue' | 'paid' | 'neutral' | 'warning' | 'plain';

export interface StatusLine {
  /** `date` (an open quote's valid-until) and `percent` (a partly converted quote's whole percent) only on quote chips. */
  chip: { key: ChipKey; tone: ChipTone; days: number | null; date?: string; percent?: string };
  /** What is still owed, and the gross it is "of" while partly paid; null when nothing is owed. */
  owed: { amount: string; of: string | null } | null;
  due: string | null;
  /** MUT-1975: a quote's remaining amount (its own currency), whether it is past its date, and that date. Quotes only. */
  quote?: { remaining: string; expired: boolean; validUntil: string | null };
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

type StatusDoc = Pick<IssuedDocument, 'docType' | 'settlement' | 'outstanding' | 'gross' | 'dueDate' | 'overdue' | 'paymentRequest' | 'quote'> & Partial<Pick<IssuedDocument, 'deliveryNote'>>;

const minorOf = (amount: string) => BigInt(amount.replace('-', '').replace('.', ''));

/** A share of the quote as a whole percent, at least 1 once anything converted (never "0% converted"). */
function convertedPercent(converted: string, quoted: string): string {
  const total = minorOf(quoted);
  if (total === 0n) return '0';
  const percent = (minorOf(converted) * 100n) / total;
  return (percent === 0n && minorOf(converted) > 0n ? 1n : percent).toString();
}

/** MUT-1975: a quote owes nothing; its chip shows only when it needs attention (Basel's rule: status only when wrong). */
function quoteStatusOf(doc: StatusDoc): StatusLine {
  const q = doc.quote;
  const quote = { remaining: q?.remaining ?? doc.gross, expired: q?.expired ?? false, validUntil: q?.validUntil ?? null };
  const line = (chip: StatusLine['chip']): StatusLine => ({ chip, owed: null, due: null, quote });
  switch (q?.status ?? 'OPEN') {
    case 'CANCELLED':
      return line({ key: 'QUOTE_CANCELLED', tone: 'neutral', days: null });
    case 'CONVERTED':
      return line({ key: 'QUOTE_CONVERTED', tone: 'neutral', days: null });
    case 'PARTLY_CONVERTED':
      return line({ key: 'QUOTE_PARTLY', tone: 'neutral', days: null, percent: convertedPercent(q!.converted, q!.quoted) });
    case 'EXPIRED':
      return line({ key: 'QUOTE_EXPIRED', tone: 'warning', days: null });
    default:
      return line({ key: 'QUOTE_OPEN', tone: 'plain', days: null, ...(quote.validUntil ? { date: quote.validUntil } : {}) });
  }
}

export function statusOf(doc: StatusDoc, today: string): StatusLine {
  if (doc.docType === 'QUOTE') return quoteStatusOf(doc);
  // MUT-2171: a delivery note owes nothing; only a cancelled one has a state to say (the page draws its own line).
  if (doc.docType === 'DELIVERY_NOTE') return { chip: { key: doc.deliveryNote?.status === 'CANCELLED' ? 'CANCELLED' : 'NOTE', tone: doc.deliveryNote?.status === 'CANCELLED' ? 'neutral' : 'plain', days: null }, owed: null, due: null };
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
