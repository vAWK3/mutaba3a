import { parseAmountInput } from '../../lib/utils';
import type { Currency, Receivable } from '../api/client';
import type { SettleCandidate } from '../data/lumpSumAllocation';

/** The rows of SettleEntryRow.tsx, from the Owed entries they show. */
export const SETTLE_ROW_ATTR = 'data-settle-row';

export type SettleRow = SettleCandidate & { receivable: Receivable };

export function toMinor(value: string, currency: Currency): number {
  return parseAmountInput(value, { currency }) ?? 0;
}

export function toSettleRow(r: Receivable): SettleRow {
  const c = r.currency as Currency;
  return { id: r.id, outstandingMinor: toMinor(r.outstanding, c), paidMinor: toMinor(r.paid, c), creditedMinor: toMinor(r.credited, c), dueDate: r.dueDate, postingDate: r.postingDate, receivable: r };
}
