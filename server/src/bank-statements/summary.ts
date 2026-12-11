import type { StatementReading } from './types.js';

/**
 * MUT-1495 (ADR-510 d5): what the archive list shows of a statement, worked out once when the read finishes and kept on
 * the read, so listing never opens the stored rows. The period is the first to the last transaction date; the total is
 * the signed sum, in minor units, of the rows in the statement's currency (negative: net money out). Rows in another
 * currency are left out (money keeps its currency, ADR-004); a statement whose currency was not read takes the one its
 * rows share. Rows whose sign was not read (`undecided`) are not in it. Never any text from the file.
 *
 * The migration's backfill (`20261211120000_mut1495_statement_archive`) repeats this rule in SQL.
 */
export interface StatementSummary {
  periodFrom: string | null;
  periodTo: string | null;
  totalMinor: string | null;
  currency: string | null;
}

export function statementSummaryOf(reading: StatementReading): StatementSummary {
  const rows = reading.transactions;
  if (rows.length === 0) return { periodFrom: null, periodTo: null, totalMinor: null, currency: null };
  const dates = rows.map((r) => r.date).sort();
  const shared = new Set(rows.map((r) => r.currency));
  const currency = reading.currency ?? (shared.size === 1 ? [...shared][0]! : null);
  const total = currency === null ? null : rows.filter((r) => r.currency === currency).reduce((sum, r) => sum + BigInt(r.amountMinor), 0n);
  return { periodFrom: dates[0]!, periodTo: dates[dates.length - 1]!, totalMinor: total === null ? null : total.toString(), currency };
}
