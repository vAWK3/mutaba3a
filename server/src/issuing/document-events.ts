import type { CopyKind } from './copies.js';
import { parseMoney, type Currency } from '../money.js';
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
 * | WRITTEN_OFF      | the Owed's `receivable.written_off` audit row (MUT-1598: the fact is a mutable column, the trail is insert-only) |
 * | WRITE_OFF_UNDONE | its `receivable.write_off_undone` audit row (source undo, or payment reopening it) |
 * | CREDITED         | a credit note on it                                                    |
 * | CANCELLED        | a payment request's (MUT-1975: or a quote's) cancellation record       |
 * | CONVERTED        | MUT-1975: on a quote, one per conversion (the document issued, its share) |
 * | FROM_QUOTE       | MUT-1975: on a document issued from a quote (the quote's number)         |
 * | ACCEPTED         | MUT-2010: a quote's acceptance (its own row; added by the route, quote-accept.ts) |
 */
export const DOCUMENT_EVENT_KINDS = ['ISSUED', 'SENT', 'SEND_FAILED', 'BOUNCED', 'SHARED', 'DOWNLOADED', 'PAYMENT', 'PAYMENT_REVERSED', 'WRITTEN_OFF', 'WRITE_OFF_UNDONE', 'CREDITED', 'CANCELLED', 'CONVERTED', 'FROM_QUOTE', 'ACCEPTED'] as const;
export type DocumentEventKind = (typeof DOCUMENT_EVENT_KINDS)[number];

export interface DocumentEvent {
  at: Date;
  kind: DocumentEventKind;
  actorUserId: string | null;
  channel?: 'EMAIL' | 'SMS' | 'SHARE';
  /** The address or number sent to; never given to an accountant (M6). */
  to?: string | null;
  copyIndex?: number;
  /** MUT-2800: what that copy was made as, when its place does not say. */
  mark?: CopyKind;
  /** WRITE_OFF_UNDONE: how the write-off was undone. */
  source?: 'undo' | 'payment';
  amountMinor?: bigint;
  currency?: string;
  /** The document's own number on ISSUED; the credit note's, the referring 320/400's or the cancellation's otherwise. */
  number?: number;
  docType?: IssuedDocType;
  /** MUT-2010: ACCEPTED: the name typed on the link or given with Mark as accepted. */
  acceptedName?: string;
}

export interface DocumentEventCopy {
  copyIndex: number;
  channel: string;
  producedAt: Date;
  producedByUserId: string;
  mark?: CopyKind | null;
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

/** One audit row of the document's own Owed: a write-off or its undo (MUT-1598). */
export interface DocumentEventWriteOff {
  at: Date;
  action: 'written_off' | 'undone';
  actorUserId: string | null;
  amountMinor: bigint;
  source?: 'undo' | 'payment';
}

export interface DocumentEventFacts {
  document: { docType: IssuedDocType; number: number; issuedAt: Date; createdByUserId: string; currency: string };
  copies: readonly DocumentEventCopy[];
  /** The live and released allocations to its Owed. Ignored for a payment request (its payments are `referring`). */
  allocations: readonly DocumentEventAllocation[];
  /** A payment request's 320s and 400s. */
  referring: ReadonlyArray<{ docType: IssuedDocType; number: number; grossMinor: bigint; issuedAt: Date; createdByUserId: string }>;
  /** The write-off and undo rows of the document's own Owed, oldest first; empty for a payment request. */
  writeOffs?: readonly DocumentEventWriteOff[];
  creditNotes: ReadonlyArray<{ number: number; grossMinor: bigint; issuedAt: Date; createdByUserId: string }>;
  cancellation: { number: number; cancelledAt: Date; createdByUserId: string } | null;
  /** MUT-1975: a quote's conversions: the document each issued and the share it covers. */
  conversions?: ReadonlyArray<{ at: Date; createdByUserId: string; docType: IssuedDocType; number: number; coversMinor: bigint }>;
  /** MUT-1975: the quote a document was issued from. */
  fromQuote?: { at: Date; createdByUserId: string; number: number } | null;
}

const RANK = new Map<DocumentEventKind, number>(DOCUMENT_EVENT_KINDS.map((k, i) => [k, i]));

const sendChannel = (recipient: string | null): 'EMAIL' | 'SMS' => ((recipient ?? '').startsWith('+') ? 'SMS' : 'EMAIL');

function copyEvents(c: DocumentEventCopy): DocumentEvent[] {
  const base = { actorUserId: c.producedByUserId, copyIndex: c.copyIndex, ...(c.mark ? { mark: c.mark } : {}) };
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
    ...(f.writeOffs ?? []).map((w): DocumentEvent => w.action === 'written_off'
      ? { at: w.at, kind: 'WRITTEN_OFF', actorUserId: w.actorUserId, amountMinor: w.amountMinor, currency: d.currency }
      : { at: w.at, kind: 'WRITE_OFF_UNDONE', actorUserId: w.actorUserId, amountMinor: w.amountMinor, currency: d.currency, source: w.source ?? 'undo' }),
    ...f.creditNotes.map((n): DocumentEvent => ({ at: n.issuedAt, kind: 'CREDITED', actorUserId: n.createdByUserId, number: n.number, amountMinor: n.grossMinor, currency: d.currency })),
    ...(f.cancellation ? [{ at: f.cancellation.cancelledAt, kind: 'CANCELLED' as const, actorUserId: f.cancellation.createdByUserId, number: f.cancellation.number }] : []),
    ...(f.conversions ?? []).map((x): DocumentEvent => ({ at: x.at, kind: 'CONVERTED', actorUserId: x.createdByUserId, number: x.number, docType: x.docType, amountMinor: x.coversMinor, currency: d.currency })),
    ...(f.fromQuote ? [{ at: f.fromQuote.at, kind: 'FROM_QUOTE' as const, actorUserId: f.fromQuote.createdByUserId, number: f.fromQuote.number, docType: 'QUOTE' as const }] : []),
  ];
  // Stable: rows of one kind keep their read order (copies by index, allocations by time).
  return events.sort((a, b) => a.at.getTime() - b.at.getTime() || RANK.get(a.kind)! - RANK.get(b.kind)!);
}

/** The audit actions a document's write-off entries read. */
export const WRITE_OFF_AUDIT_ACTIONS = ['receivable.written_off', 'receivable.write_off_undone'] as const;

/** An audit row of the Owed as a log fact; null for a row with no readable amount. `metadata.amount` is the decimal text `formatMoney` wrote. */
export function writeOffOfAudit(row: { action: string; actorId: string | null; createdAt: Date; metadata?: unknown }, currency: Currency): DocumentEventWriteOff | null {
  const meta = (row.metadata ?? {}) as { amount?: unknown; source?: unknown };
  if (typeof meta.amount !== 'string') return null;
  let amountMinor: bigint;
  try {
    amountMinor = parseMoney(meta.amount, currency).minor;
  } catch {
    return null;
  }
  if (row.action === 'receivable.written_off') return { at: row.createdAt, action: 'written_off', actorUserId: row.actorId, amountMinor };
  if (row.action === 'receivable.write_off_undone') return { at: row.createdAt, action: 'undone', actorUserId: row.actorId, amountMinor, source: meta.source === 'payment' ? 'payment' : 'undo' };
  return null;
}
