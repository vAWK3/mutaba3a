import type { BankStatementReadRecord, StatementChoiceRecord } from '../repositories/ports.js';
import type { ConfirmedStatementRow } from './suggest.js';

/** MUT-2558: the most confirmed statements one review is compared with (the newest that cover its days). */
export const CONFIRMED_READS_MAX = 24;

/** The rows of a confirmed statement that went to `organizationId`, with the day and money the bank printed. Both stores use it. */
export function confirmedRowsFor(
  read: Pick<BankStatementReadRecord, 'id' | 'organizationId' | 'result'>,
  choices: readonly Pick<StatementChoiceRecord, 'rowKey' | 'sign' | 'targetProfileId'>[],
  statementMonth: string,
  organizationId: string,
  range: { from: string; to: string },
): ConfirmedStatementRow[] {
  if (!read.result) return [];
  const byKey = new Map(choices.map((c) => [c.rowKey, c] as const));
  const here = (row: { rowKey: string; date: string }) => (byKey.get(row.rowKey)?.targetProfileId ?? read.organizationId) === organizationId && row.date >= range.from && row.date <= range.to;
  const row = (r: { date: string; currency: string }, amountMinor: string): ConfirmedStatementRow => ({ readId: read.id, statementMonth, date: r.date, amountMinor, currency: r.currency });
  return [
    ...read.result.transactions.filter(here).map((t) => row(t, t.amountMinor)),
    ...(read.result.undecided ?? []).filter(here).flatMap((u) => {
      const sign = byKey.get(u.rowKey)?.sign;
      return sign ? [row(u, sign === 'OUT' ? `-${u.amountMinor}` : u.amountMinor)] : [];
    }),
  ];
}
