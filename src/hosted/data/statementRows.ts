import type { StatementScheduleItem } from '../api/client';

/**
 * MUT-2090 (epic MUT-2085, `ux.md` 4.2): how Home's Add statement rows read, pure. The server decides the state, the day and
 * the order (ADR-640): a DUE row whose day has passed prints its date with no mark until the server says LATE, and the
 * client never sorts or marks anything itself. `today` is the profile's own date, used only to word the line.
 */

/** Which line a row prints; the words are the copy deck's (`hosted.home.statements.*`). */
export type StatementLine = 'late' | 'due' | 'dueToday' | 'next' | 'toReview' | 'added';

/** The weight of a row's Add: tonal when a statement is needed now, outlined for the next one, none when nothing is left to add. */
export type AddWeight = 'tonal' | 'secondary' | null;

/** The lane shows this many accounts before Show all; a late one is never folded away. */
export const SHOWN_ACCOUNTS = 3;

export function statementLine(item: Pick<StatementScheduleItem, 'state' | 'dueOn'>, today: string): StatementLine {
  switch (item.state) {
    case 'LATE':
      return 'late';
    case 'TO_CONFIRM':
      return 'toReview';
    case 'ADDED':
      return 'added';
    default:
      return item.dueOn === today ? 'dueToday' : item.dueOn < today ? 'due' : 'next';
  }
}

export function addWeight(line: StatementLine): AddWeight {
  if (line === 'late' || line === 'due' || line === 'dueToday') return 'tonal';
  return line === 'next' ? 'secondary' : null;
}

/** Whether Add on this row is for a statement that is due now or late (the `due` of `home_add_action`). */
export const isDueNow = (line: StatementLine): boolean => addWeight(line) === 'tonal';

/**
 * The rows the lane shows, in the server's order: the first three, or every late one when more than three are late. A row
 * the server put after the cut stays in the drawer. `hidden` > 0 shows Show all.
 */
export function visibleAccounts<T extends Pick<StatementScheduleItem, 'state'>>(accounts: readonly T[]): { shown: T[]; hidden: number } {
  const late = accounts.filter((a) => a.state === 'LATE').length;
  const count = Math.max(SHOWN_ACCOUNTS, late);
  return { shown: accounts.slice(0, count), hidden: Math.max(0, accounts.length - count) };
}

/** The statement day a person can choose: 1 to 28 (a month always has them), or Automatic (null). */
export const STATEMENT_DAYS: readonly number[] = Array.from({ length: 28 }, (_, i) => i + 1);

/** What a day change sends to analytics: never the day itself. */
export const dayChoice = (day: number | null): 'auto' | 'day' => (day === null ? 'auto' : 'day');
