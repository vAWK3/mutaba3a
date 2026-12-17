import { addDays, daysBetween, type IsoDate } from '../dates.js';
import { matchScore } from '../expenses/similarity.js';
import { BANK_DATE_TOLERANCE_DAYS, CARD_POSTING_MONTHS_AFTER, CHEQUE_EARLY_DAYS, ISSUED_CHEQUE_WINDOW_DAYS, RECEIVED_CHEQUE_WINDOW_DAYS } from './reconcile-config.js';
import type { SnapCheque, SnapCoverage, SnapExpense, SnapStatementRow } from './types.js';

/**
 * MUT-1804 (ADR-636): which statement row stands for which expense or cheque, built once per run and read by R18–R21.
 * Pure and deterministic: every candidate pair gets a rank, pairs are taken best first, each row, expense and cheque at
 * most once (a cheque matches one bank row, D2 (1); one expense per instalment charge, D2 (2)).
 *
 * Ranks, best first: (1) the expense the row's own Confirm made or linked; (2) a cheque, ISSUED for money out and
 * RECEIVED for money in, inside its window; (3) any other expense of the same amount and currency inside the date
 * tolerance (bank ±3 days; a card purchase may post in its month or the next, D2 (4)), the same account first, then
 * `similarity.ts`'s vendor ranking, then the nearest date.
 */

export interface Reconciliation {
  /** Row id → the expense it stands for. */
  rowExpense: ReadonlyMap<string, string>;
  /** Row id → the cheque it stands for. */
  rowCheque: ReadonlyMap<string, string>;
  expenseRow: ReadonlyMap<string, SnapStatementRow>;
  chequeRow: ReadonlyMap<string, SnapStatementRow>;
}

const CLEARING_STATES: Record<SnapCheque['direction'], ReadonlySet<string>> = { ISSUED: new Set(['ISSUED', 'CLEARED']), RECEIVED: new Set(['DEPOSITED', 'CLEARED']) };

const monthOf = (d: string): string => d.slice(0, 7);
export function addMonths(month: string, n: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12);
  return `${String(yy)}-${String(((m % 12) + 12) % 12 + 1).padStart(2, '0')}`;
}

/** The months from `from` to `to` (YYYY-MM-DD), both included. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = monthOf(from); m <= monthOf(to); m = addMonths(m, 1)) out.push(m);
  return out;
}

/**
 * The first and last day a cheque is expected on the bank statement (D2 (3)): an ISSUED one up to 30 days after the date
 * on it; a RECEIVED one up to 10 days after it was handed over, or after its date when it is post-dated (it cannot clear
 * before). A few days early are allowed either way.
 */
export function chequeWindow(c: Pick<SnapCheque, 'direction' | 'maturityOn' | 'handedOn'>): { from: IsoDate; to: IsoDate } {
  const base = c.direction === 'ISSUED' ? c.maturityOn : c.maturityOn > c.handedOn ? c.maturityOn : c.handedOn;
  return { from: addDays(base, -CHEQUE_EARLY_DAYS), to: addDays(base, c.direction === 'ISSUED' ? ISSUED_CHEQUE_WINDOW_DAYS : RECEIVED_CHEQUE_WINDOW_DAYS) };
}

/** Whether an expense dated `on` could be this row, by the date alone. */
export function datesFit(row: Pick<SnapStatementRow, 'kind' | 'date'>, on: IsoDate): boolean {
  const apart = daysBetween(on, row.date);
  if (Math.abs(apart) <= BANK_DATE_TOLERANCE_DAYS) return true;
  return row.kind === 'CARD' && apart > 0 && monthOf(row.date) <= addMonths(monthOf(on), CARD_POSTING_MONTHS_AFTER);
}

function amountsFit(row: SnapStatementRow, e: Pick<SnapExpense, 'amountMinor' | 'currency'>): boolean {
  if (e.currency === row.currency && e.amountMinor === row.amountMinor) return true;
  return row.original !== null && e.currency === row.original.currency && e.amountMinor === row.original.amountMinor;
}

interface Edge {
  rank: number;
  score: number;
  rowId: string;
  target: string;
  kind: 'expense' | 'cheque';
}

export function reconcile(rows: readonly SnapStatementRow[], expenses: readonly SnapExpense[], cheques: readonly SnapCheque[]): Reconciliation {
  const edges: Edge[] = [];
  for (const row of rows) {
    if (!row.expected) continue;
    if (row.direction === 'OUT') {
      for (const e of expenses) {
        if (!amountsFit(row, e) || !datesFit(row, e.occurredOn)) continue;
        const own = row.confirmId !== null && (e.statementConfirmIds ?? []).includes(row.confirmId);
        const sameAccount = row.accountId !== null && e.paymentAccountId === row.accountId ? 1 : 0;
        const vendor = matchScore({ amountMinor: e.amountMinor, currency: e.currency, occurredOn: row.date, vendor: row.vendor }, { amountMinor: e.amountMinor, currency: e.currency, occurredOn: row.date, vendor: e.vendor }).score;
        edges.push({ rank: own ? 0 : 2, score: sameAccount * 10 + vendor - Math.abs(daysBetween(e.occurredOn, row.date)) / 100, rowId: row.id, target: e.id, kind: 'expense' });
      }
    }
    if (row.kind !== 'BANK') continue;
    for (const c of cheques) {
      if ((row.direction === 'OUT') !== (c.direction === 'ISSUED') || !CLEARING_STATES[c.direction].has(c.state)) continue;
      if (c.currency !== row.currency || c.amountMinor !== row.amountMinor) continue;
      const w = chequeWindow(c);
      if (row.date < w.from || row.date > w.to) continue;
      edges.push({ rank: 1, score: -Math.abs(daysBetween(w.from, row.date)) / 100, rowId: row.id, target: c.id, kind: 'cheque' });
    }
  }
  edges.sort((a, b) => a.rank - b.rank || b.score - a.score || a.rowId.localeCompare(b.rowId) || a.target.localeCompare(b.target));

  const byId = new Map(rows.map((r) => [r.id, r]));
  const rowExpense = new Map<string, string>();
  const rowCheque = new Map<string, string>();
  const expenseRow = new Map<string, SnapStatementRow>();
  const chequeRow = new Map<string, SnapStatementRow>();
  for (const edge of edges) {
    if (rowExpense.has(edge.rowId) || rowCheque.has(edge.rowId)) continue;
    const row = byId.get(edge.rowId)!;
    if (edge.kind === 'expense') {
      if (expenseRow.has(edge.target)) continue;
      rowExpense.set(edge.rowId, edge.target);
      expenseRow.set(edge.target, row);
    } else {
      if (chequeRow.has(edge.target)) continue;
      rowCheque.set(edge.rowId, edge.target);
      chequeRow.set(edge.target, row);
    }
  }
  return { rowExpense, rowCheque, expenseRow, chequeRow };
}

/** The months each account's confirmed statements cover; `null` = a statement linked to no account (bank coverage for R21). */
export function coveredMonths(coverage: readonly SnapCoverage[]): { byAccount: ReadonlyMap<string, ReadonlySet<string>>; bank: ReadonlySet<string> } {
  const byAccount = new Map<string, Set<string>>();
  const bank = new Set<string>();
  for (const c of coverage) {
    if (c.accountId !== null) {
      const set = byAccount.get(c.accountId) ?? new Set<string>();
      for (const m of c.months) set.add(m);
      byAccount.set(c.accountId, set);
    }
    if (c.kind === 'BANK') for (const m of c.months) bank.add(m);
  }
  return { byAccount, bank };
}
