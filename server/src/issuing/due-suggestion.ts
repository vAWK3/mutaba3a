import type { IsoDate } from '../dates.js';

/**
 * MUT-1607 (plan mut-1580-1578, Q4): the due date a new invoice starts with, as days after its date: the last one used
 * for this customer, else the profile's last, else the legacy "payment terms" default, else nothing.
 */
export type DueSource = 'CUSTOMER' | 'PROFILE' | 'TERMS' | 'NONE';

export interface DueHistoryRow {
  documentDate: IsoDate;
  /** What the document printed; null when none was given, and before the column. */
  dueDate: IsoDate | null;
  /** Its Owed's due date, read only for a document that printed none. */
  receivableDueDate: IsoDate | null;
}

const DAY_MS = 86_400_000;
export const MAX_SUGGESTED_DAYS = 365;

const daysBetween = (from: IsoDate, to: IsoDate): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/**
 * The newest row that says an offset (newest first): its printed due date, else (a document from before the column) its
 * Owed's due date when that is after the document date (a due date equal to it means none was given). Offsets outside
 * 0..365 are not suggested.
 */
export function lastDueDays(rows: readonly DueHistoryRow[]): number | null {
  for (const row of rows) {
    const days = row.dueDate !== null ? daysBetween(row.documentDate, row.dueDate) : row.receivableDueDate !== null ? daysBetween(row.documentDate, row.receivableDueDate) : null;
    if (days === null) continue;
    if (row.dueDate === null && days <= 0) continue;
    if (days >= 0 && days <= MAX_SUGGESTED_DAYS) return days;
  }
  return null;
}

export function suggestDue(input: { customer: readonly DueHistoryRow[] | null; profile: readonly DueHistoryRow[]; paymentTermsDays: number | null }): { days: number | null; source: DueSource } {
  const customer = input.customer ? lastDueDays(input.customer) : null;
  if (customer !== null) return { days: customer, source: 'CUSTOMER' };
  const profile = lastDueDays(input.profile);
  if (profile !== null) return { days: profile, source: 'PROFILE' };
  if (input.paymentTermsDays !== null) return { days: input.paymentTermsDays, source: 'TERMS' };
  return { days: null, source: 'NONE' };
}
