import type { IssuedDocType } from './types.js';

/**
 * MUT-1641 (M5): a document's log, read from the rows its state already stands on. It has no table of its own: every
 * row read is insert-only or attributed (time and user) and kept with the document, so the log cannot drift from the
 * state. Paid and Partly paid are not entries; the reader computes the state after each payment.
 *
 * | Kind             | Row                                                                    |
 * | ISSUED           | the document                                                           |
 * | SENT             | a SEND copy whose delivery did not fail (channel, to)                  |
 * | SEND_FAILED      | a SEND copy the provider never took (its delivery row, FAILED)         |
 * | BOUNCED          | a SEND copy the provider bounced (its delivery row, at the bounce)      |
 * | SHARED           | a SHARE or EMAIL copy                                                  |
 * | DOWNLOADED       | a DOWNLOAD or PRINT copy (copyIndex 0 is the original)                  |
 * | PAYMENT          | an allocation to its Owed; for a payment request, a 320/400 referring to it |
 * | PAYMENT_REVERSED | that allocation's payment reversed (a bounced cheque) or the allocation released |
 * | CREDITED         | a credit note on it                                                    |
 * | CANCELLED        | a payment request's cancellation record                                |
 */
export const DOCUMENT_EVENT_KINDS = ['ISSUED', 'SENT', 'SEND_FAILED', 'BOUNCED', 'SHARED', 'DOWNLOADED', 'PAYMENT', 'PAYMENT_REVERSED', 'CREDITED', 'CANCELLED'] as const;
export type DocumentEventKind = (typeof DOCUMENT_EVENT_KINDS)[number];

export interface DocumentEvent {
  at: Date;
  kind: DocumentEventKind;
  actorUserId: string | null;
  channel?: 'EMAIL' | 'SMS' | 'SHARE';
  /** The address or number sent to; never given to an accountant (M6). */
  to?: string | null;
  copyIndex?: number;
  amountMinor?: bigint;
  currency?: string;
  /** The document's own number on ISSUED; the credit note's, the referring 320/400's or the cancellation's otherwise. */
  number?: number;
  docType?: IssuedDocType;
}

export interface DocumentEventCopy {
  copyIndex: number;
  channel: string;
  producedAt: Date;
  producedByUserId: string;
  recipient: string | null;
  delivery: { state: string; updatedAt: Date } | null;
}

export interface DocumentEventAllocation {
  amountMinor: bigint;
  createdAt: Date;
  releasedAt: Date | null;
  paymentCreatedByUserId: string | null;
  paymentReversedAt: Date | null;
}

export interface DocumentEventFacts {
  document: { docType: IssuedDocType; number: number; issuedAt: Date; createdByUserId: string; currency: string };
  copies: readonly DocumentEventCopy[];
  /** The live and released allocations to its Owed. Ignored for a payment request (its payments are `referring`). */
  allocations: readonly DocumentEventAllocation[];
  /** A payment request's 320s and 400s. */
  referring: ReadonlyArray<{ docType: IssuedDocType; number: number; grossMinor: bigint; issuedAt: Date; createdByUserId: string }>;
  creditNotes: ReadonlyArray<{ number: number; grossMinor: bigint; issuedAt: Date; createdByUserId: string }>;
  cancellation: { number: number; cancelledAt: Date; createdByUserId: string } | null;
}

const RANK = new Map<DocumentEventKind, number>(DOCUMENT_EVENT_KINDS.map((k, i) => [k, i]));

const sendChannel = (recipient: string | null): 'EMAIL' | 'SMS' => ((recipient ?? '').startsWith('+') ? 'SMS' : 'EMAIL');

function copyEvents(c: DocumentEventCopy): DocumentEvent[] {
  const base = { actorUserId: c.producedByUserId, copyIndex: c.copyIndex };
  if (c.channel === 'SEND') {
    const sent = { ...base, channel: sendChannel(c.recipient), to: c.recipient };
    if (c.delivery?.state === 'FAILED') return [{ at: c.delivery.updatedAt, kind: 'SEND_FAILED', ...sent }];
    const out: DocumentEvent[] = [{ at: c.producedAt, kind: 'SENT', ...sent }];
    if (c.delivery?.state === 'BOUNCED') out.push({ at: c.delivery.updatedAt, kind: 'BOUNCED', ...sent });
    return out;
  }
  if (c.channel === 'SHARE' || c.channel === 'EMAIL') return [{ at: c.producedAt, kind: 'SHARED', ...base, channel: 'SHARE' }];
  return [{ at: c.producedAt, kind: 'DOWNLOADED', ...base }];
}

function paymentEvents(f: DocumentEventFacts): DocumentEvent[] {
  const currency = f.document.currency;
  if (f.document.docType === 'PAYMENT_REQUEST') {
    return f.referring.map((r) => ({ at: r.issuedAt, kind: 'PAYMENT', actorUserId: r.createdByUserId, amountMinor: r.grossMinor, currency, number: r.number, docType: r.docType }));
  }
  return f.allocations.flatMap((a) => {
    const paid: DocumentEvent = { at: a.createdAt, kind: 'PAYMENT', actorUserId: a.paymentCreatedByUserId, amountMinor: a.amountMinor, currency };
    const undoneAt = a.paymentReversedAt ?? a.releasedAt;
    return undoneAt ? [paid, { ...paid, at: undoneAt, kind: 'PAYMENT_REVERSED' as const }] : [paid];
  });
}

export function documentEventsOf(f: DocumentEventFacts): DocumentEvent[] {
  const { document: d } = f;
  const events: DocumentEvent[] = [
    { at: d.issuedAt, kind: 'ISSUED', actorUserId: d.createdByUserId, number: d.number },
    ...f.copies.flatMap(copyEvents),
    ...paymentEvents(f),
    ...f.creditNotes.map((n): DocumentEvent => ({ at: n.issuedAt, kind: 'CREDITED', actorUserId: n.createdByUserId, number: n.number, amountMinor: n.grossMinor, currency: d.currency })),
    ...(f.cancellation ? [{ at: f.cancellation.cancelledAt, kind: 'CANCELLED' as const, actorUserId: f.cancellation.createdByUserId, number: f.cancellation.number }] : []),
  ];
  // Stable: rows of one kind keep their read order (copies by index, allocations by time).
  return events.sort((a, b) => a.at.getTime() - b.at.getTime() || RANK.get(a.kind)! - RANK.get(b.kind)!);
}
