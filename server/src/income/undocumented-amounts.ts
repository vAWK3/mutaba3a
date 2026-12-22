/**
 * MUT-2386 (epic MUT-2025, ADR-729): the Owed and Received money no document stands for, which "Show without document"
 * mixes into the Income list. Pure: the route hands it the due inputs (ADR-270) with what is already documented.
 *
 * Money is shown once: every allocation is counted with its Owed, so a payment is a row only for what it has not
 * allocated (or refunded). An amount a document already stands for is never in a row, and neither is written-off money.
 * The documents themselves are the `billing=true` list (`billing-documents.ts`); this is the rest.
 */
import type { IsoDate } from '../dates.js';
import type { JurisdictionPack } from '../jurisdictions/index.js';
import { documentsDue, type DocumentsDueInput, type DuePaymentInput, type DueReceivableInput } from '../issuing/documents-due.js';
import { normaliseText, type ParsedSearch } from '../issuing/list-filter.js';
import { inAmountRange, type AmountRange } from '../search/list-search.js';

export const UNDOCUMENTED_STATES = ['TO_COLLECT', 'PARTLY_COLLECTED', 'COLLECTED'] as const;
export type UndocumentedState = (typeof UNDOCUMENTED_STATES)[number];
export const UNDOCUMENTED_MARKS = ['TO_ISSUE', 'TO_ATTACH', 'WITHOUT_DOCUMENT'] as const;
export type UndocumentedMark = (typeof UNDOCUMENTED_MARKS)[number];
export type UndocumentedSource = 'owed' | 'received';

export interface AmountsReceivable extends DueReceivableInput {
  writtenOffMinor: bigint;
  dueDate: IsoDate;
  title: string | null;
  customerName: string | null;
}

export interface AmountsPayment extends DuePaymentInput {
  /** Live allocations plus money refunded to the client: what is no longer the payment's own. */
  allocatedMinor: bigint;
  customerName: string | null;
  /** MUT-85: the gross of each per-entry document of a lump sum, by the Owed whose share it stands for. */
  shareDocumentMinor?: ReadonlyMap<string, bigint>;
}

export interface AmountsInput extends Omit<DocumentsDueInput, 'receivables' | 'payments'> {
  receivables: readonly AmountsReceivable[];
  /** Posted payments not made by a document; `documented` includes a later payment line's document. */
  payments: readonly AmountsPayment[];
}

export interface UndocumentedAmount {
  source: UndocumentedSource;
  id: string;
  number: string;
  title: string | null;
  customerId: string | null;
  customerName: string | null;
  date: IsoDate;
  /** An Owed's due date; null for a Received. */
  dueDate: IsoDate | null;
  overdue: boolean;
  /** What the row stands for: the open rest plus what undocumented payments paid. */
  amountMinor: bigint;
  /** Still to collect. */
  leftMinor: bigint;
  currency: string;
  state: UndocumentedState;
  mark: UndocumentedMark;
}

const min0 = (n: bigint) => (n > 0n ? n : 0n);

/** Every row, newest first (`compareAmounts`). `today` is the profile's day. */
export function undocumentedAmounts(input: AmountsInput, pack: Pick<JurisdictionPack, 'currency'>, today: IsoDate): UndocumentedAmount[] {
  const open = input.payments.filter((p) => p.status === 'POSTED' && p.origin !== 'ISSUED_DOCUMENT' && !p.documented && !p.externalInvoice);
  const paidBy = new Map<string, bigint>();
  for (const p of open) {
    for (const a of p.allocations) {
      if (p.documentedShares?.includes(a.receivableId)) continue;
      paidBy.set(a.receivableId, (paidBy.get(a.receivableId) ?? 0n) + a.amountMinor);
    }
  }
  const due = dueEntries(input, pack);
  const markOf = (notForInvoice: boolean, isDue: boolean): UndocumentedMark =>
    notForInvoice || !isDue ? 'WITHOUT_DOCUMENT' : input.issuesElsewhere ? 'TO_ATTACH' : 'TO_ISSUE';

  const rows: UndocumentedAmount[] = [];
  for (const r of input.receivables) {
    if (r.deleted || r.origin === 'ISSUED_DOCUMENT' || r.documented || r.paymentRequestId || r.externalInvoice) continue;
    const left = min0(r.grossMinor - r.creditedMinor - r.paidMinor - r.writtenOffMinor);
    const paid = paidBy.get(r.id) ?? 0n;
    const amount = left + paid;
    if (amount === 0n) continue;
    const state: UndocumentedState = left === 0n ? 'COLLECTED' : paid > 0n ? 'PARTLY_COLLECTED' : 'TO_COLLECT';
    rows.push({
      source: 'owed', id: r.id, number: r.number, title: r.title, customerId: r.customerId, customerName: r.customerName,
      date: r.postingDate, dueDate: r.dueDate, overdue: left > 0n && r.dueDate < today,
      amountMinor: amount, leftMinor: left, currency: r.currency, state, mark: markOf(r.notForInvoice, due.owed.has(r.id)),
    });
  }
  for (const p of open) {
    const rest = min0(p.amountMinor - p.allocatedMinor - releasedShareMinor(p));
    if (rest === 0n) continue;
    rows.push({
      source: 'received', id: p.id, number: p.number, title: null, customerId: p.customerId, customerName: p.customerName,
      date: p.receivedOn, dueDate: null, overdue: false,
      amountMinor: rest, leftMinor: 0n, currency: p.currency, state: 'COLLECTED', mark: markOf(p.notForInvoice, due.payments.has(p.id)),
    });
  }
  return rows.sort(compareAmounts);
}

/** A share's document still stands for its money after the allocation it documented was released or cut (MUT-444). */
function releasedShareMinor(p: AmountsPayment): bigint {
  let released = 0n;
  for (const [owed, gross] of p.shareDocumentMinor ?? []) {
    const live = p.allocations.filter((a) => a.receivableId === owed).reduce((sum, a) => sum + a.amountMinor, 0n);
    released += min0(gross - live);
  }
  return released;
}

/**
 * The entries with a document due, from the To issue rule itself (`documentsDue`), asked as if the profile issued here.
 * An Owed is also due one when a payment on it is (the default client gets the invoice-receipt on payment), so its row
 * is never marked "Without document" while its money waits on To issue.
 */
function dueEntries(input: AmountsInput, pack: Pick<JurisdictionPack, 'currency'>): { owed: Set<string>; payments: Set<string> } {
  const owed = new Set<string>();
  const payments = new Set<string>();
  const allocationsOf = new Map(input.payments.map((p) => [p.id, p.allocations]));
  for (const item of documentsDue({ ...input, issuesElsewhere: false }, pack)) {
    if (item.entry.kind === 'receivable') {
      owed.add(item.entry.id);
      continue;
    }
    payments.add(item.entry.id);
    if (item.shareOf) owed.add(item.shareOf);
    else for (const a of allocationsOf.get(item.entry.id) ?? []) owed.add(a.receivableId);
  }
  return { owed, payments };
}

/** Newest day first; on one day the Owed, then the Received, then by id. */
export function compareAmounts(a: AmountKey, b: AmountKey): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.source !== b.source) return a.source === 'owed' ? -1 : 1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export type AmountKey = Pick<UndocumentedAmount, 'date' | 'source' | 'id'>;

export interface AmountFilter {
  state?: 'unpaid' | 'overdue' | 'paid';
  customerId?: string;
  currency?: string;
  from?: IsoDate;
  to?: IsoDate;
  search?: ParsedSearch | null;
  amountRange?: AmountRange;
}

/** The documents list's filters, with its meanings (`listFilterOf`, `matchesStatus`, `matchesSearch`). */
export function matchesAmount(row: UndocumentedAmount, filter: AmountFilter): boolean {
  if (filter.state === 'unpaid' && row.state === 'COLLECTED') return false;
  if (filter.state === 'overdue' && !row.overdue) return false;
  if (filter.state === 'paid' && row.state !== 'COLLECTED') return false;
  if (filter.customerId && row.customerId !== filter.customerId) return false;
  if (filter.currency && row.currency !== filter.currency) return false;
  if (filter.from && row.date < filter.from) return false;
  if (filter.to && row.date > filter.to) return false;
  if (filter.amountRange && !inAmountRange(row.amountMinor, filter.amountRange)) return false;
  const search = filter.search;
  if (!search) return true;
  return (
    (row.customerName !== null && normaliseText(row.customerName).includes(search.text)) ||
    row.number.toUpperCase() === search.numberTerm ||
    search.amountsMinor.some((m) => m === row.amountMinor || m === row.leftMinor)
  );
}
