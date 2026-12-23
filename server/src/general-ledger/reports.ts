import { YEAR_CLOSE_SOURCE, type AccountType, type SystemRole } from './records.js';
import type { EntryKind } from './journal.js';

/**
 * MUT-1287 (epic MUT-1277; general-ledger.md T10): the four reports, pure over one shape of line. Two inputs feed them: the
 * stored journal (accrual) and the derived cash journal (reader.ts `cashReportSource`); the adding up is here, once.
 * Amounts are home-currency minor units; a balance is debit minus credit.
 */
export const REPORT_DIMENSIONS = ['customerId', 'vendorId', 'projectId', 'paymentAccountId', 'branchKey'] as const;
export type ReportDimension = (typeof REPORT_DIMENSIONS)[number];

export interface ReportFilter {
  /** Entries dated after it are left out. */
  to: string;
  dimension?: { key: ReportDimension; value: string } | undefined;
}

export interface ReportLine {
  entryId: string;
  entryDate: string;
  number: number;
  lineNo: number;
  accountId: string;
  debitMinor: bigint;
  creditMinor: bigint;
  kind: EntryKind;
  memo: string | null;
  source: { type: string; id: string } | null;
}

export interface ReportAccount {
  id: string;
  code: string | null;
  names: { ar: string; en: string; he: string };
  type: AccountType;
  systemRole: SystemRole | null;
}

export interface TrialRow {
  account: ReportAccount;
  opening: bigint;
  debit: bigint;
  credit: bigint;
  closing: bigint;
}

/** MUT-1285: a year's closing entry or its reversal. A period's report shows the year as it was before it closed; the next year opens after it. */
export const isYearClose = (l: Pick<ReportLine, 'kind' | 'source'>) => l.kind === 'YEAR_CLOSE' || l.source?.type === YEAR_CLOSE_SOURCE;
/** Before the period, or brought into it by the opening entry (MUT-1283). */
export const isOpening = (l: Pick<ReportLine, 'entryDate' | 'kind'>, from: string) => l.entryDate < from || (l.kind === 'OPENING' && l.entryDate === from);
const balanceOf = (l: ReportLine) => l.debitMinor - l.creditMinor;
const byCode = (a: ReportAccount, b: ReportAccount) => (a.code ?? a.id).localeCompare(b.code ?? b.id);

export function trialBalance(accounts: readonly ReportAccount[], lines: readonly ReportLine[], from: string) {
  const sums = new Map<string, { opening: bigint; debit: bigint; credit: bigint }>();
  for (const line of lines) {
    if (isYearClose(line) && !isOpening(line, from)) continue;
    const sum = sums.get(line.accountId) ?? { opening: 0n, debit: 0n, credit: 0n };
    sums.set(line.accountId, sum);
    if (isOpening(line, from)) sum.opening += balanceOf(line);
    else {
      sum.debit += line.debitMinor;
      sum.credit += line.creditMinor;
    }
  }
  const rows: TrialRow[] = [...accounts]
    .sort(byCode)
    .flatMap((account) => {
      const sum = sums.get(account.id);
      return sum ? [{ account, ...sum, closing: sum.opening + sum.debit - sum.credit }] : [];
    });
  const total = (key: 'opening' | 'debit' | 'credit' | 'closing') => rows.reduce((s, r) => s + r[key], 0n);
  return { rows, totals: { opening: total('opening'), debit: total('debit'), credit: total('credit'), closing: total('closing') } };
}

export interface AmountRow {
  account: ReportAccount;
  amount: bigint;
}

/** Each account of `type` with its amount in that type's own direction: income, liabilities and equity are credits. */
function section(accounts: readonly ReportAccount[], lines: readonly ReportLine[], type: AccountType) {
  const sign = type === 'ASSET' || type === 'EXPENSE' ? 1n : -1n;
  const sums = new Map<string, bigint>();
  for (const line of lines) sums.set(line.accountId, (sums.get(line.accountId) ?? 0n) + sign * balanceOf(line));
  const rows: AmountRow[] = [...accounts].sort(byCode).flatMap((account) => {
    const amount = account.type === type ? sums.get(account.id) : undefined;
    return amount ? [{ account, amount }] : [];
  });
  return { rows, total: rows.reduce((s, r) => s + r.amount, 0n) };
}

export function profitAndLoss(accounts: readonly ReportAccount[], lines: readonly ReportLine[], from: string, includeYearClose: boolean) {
  const inRange = lines.filter((l) => l.entryDate >= from && (includeYearClose || !isYearClose(l)));
  const income = section(accounts, inRange, 'INCOME');
  const expenses = section(accounts, inRange, 'EXPENSE');
  return { income, expenses, net: income.total - expenses.total };
}

/** As of the filter's `to`. `earnings`: income less expenses not yet closed into equity by a year close. */
export function balanceSheet(accounts: readonly ReportAccount[], lines: readonly ReportLine[]) {
  const assets = section(accounts, lines, 'ASSET');
  const liabilities = section(accounts, lines, 'LIABILITY');
  const equity = section(accounts, lines, 'EQUITY');
  const earnings = section(accounts, lines, 'INCOME').total - section(accounts, lines, 'EXPENSE').total;
  return { assets, liabilities, equity, earnings, totalEquity: equity.total + earnings };
}

export interface CardCursor {
  entryDate: string;
  number: number;
  lineNo: number;
}
const cardOrder = (a: CardCursor, b: CardCursor) => a.entryDate.localeCompare(b.entryDate) || a.number - b.number || a.lineNo - b.lineNo;

/** One account's lines from `from`, oldest first, each with the balance after it. `after`: the last line already given. */
export function accountCard(lines: readonly ReportLine[], accountId: string, from: string, page: { limit: number; after: CardCursor | null }) {
  const own = lines.filter((l) => l.accountId === accountId).sort(cardOrder);
  const opening = own.reduce((s, l) => (isOpening(l, from) ? s + balanceOf(l) : s), 0n);
  let balance = opening;
  const rows = own.filter((l) => !isOpening(l, from)).map((line) => ({ line, balance: (balance += balanceOf(line)) }));
  const left = page.after ? rows.filter((r) => cardOrder(page.after!, r.line) < 0) : rows;
  const items = left.slice(0, page.limit);
  const last = items.at(-1)?.line;
  return { opening, closing: balance, items, next: left.length > page.limit && last ? { entryDate: last.entryDate, number: last.number, lineNo: last.lineNo } : null };
}

/** `2026`, `2026-Q4` or `2026-10` as its first and last day. */
export function periodRange(period: string): { from: string; to: string } | null {
  const match = /^(\d{4})(?:-(?:Q([1-4])|(0[1-9]|1[0-2])))?$/.exec(period);
  if (!match) return null;
  const [, year, quarter, month] = match;
  const first = month ? Number(month) : quarter ? Number(quarter) * 3 - 2 : 1;
  const last = month ? first : quarter ? first + 2 : 12;
  const day = (m: number, d: number) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { from: day(first, 1), to: day(last, new Date(Date.UTC(Number(year), last, 0)).getUTCDate()) };
}
