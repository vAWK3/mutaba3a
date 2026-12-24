import type { IsoMonth } from '../dates.js';
import type { BudgetLineRecord } from '../repositories/ports.js';
import { amountIn, isEveryMonth } from './amounts.js';

/**
 * MUT-1517 (ADR-743): a month's budget against what happened. Pure. The rows are the ledger's own (`readActual` hands in
 * the approved expenses with supplier credits, and the money received with refunds taken off), so the figures here sum to
 * the expense summary's and the activity summary's to the last minor unit: every row lands on exactly one line, or in
 * "not budgeted".
 */
export interface SpentRow {
  currency: string;
  amountMinor: bigint;
  categoryId: string | null;
  projectId: string | null;
  /** A supplier credit: in totals, never in counts. */
  credit?: boolean;
}

export interface ReceivedRow {
  currency: string;
  amountMinor: bigint;
  customerId: string | null;
  projectId: string | null;
  /** A refund: in totals, never in counts. */
  refund?: boolean;
}

/** MUT-2452: money an owner took from a business to their You. */
export interface PaidRow {
  /** The business. */
  organizationId: string;
  /** The owner's You. */
  toProfileId: string;
  currency: string;
  amountMinor: bigint;
}

export type LineGroup = 'income' | 'everyMonth' | 'someMonths' | 'transfers';

export interface LineVsActual {
  line: BudgetLineRecord;
  group: LineGroup;
  budgetedMinor: bigint;
  /**
   * On a transfer to the owner's You: what they paid themselves (MUT-2452). Null on any other transfer, and while Pay
   * yourself is off: nothing records that money. A transfer is never income or cost, so it is in no total either way.
   */
  actualMinor: bigint | null;
}

export interface NotBudgetedRow {
  direction: 'IN' | 'OUT';
  currency: string;
  categoryId: string | null;
  customerId: string | null;
  totalMinor: bigint;
  count: number;
}

export interface CurrencyTotals {
  currency: string;
  incomeBudgetedMinor: bigint;
  incomeActualMinor: bigint;
  expenseBudgetedMinor: bigint;
  /** On budget lines only; what has no line is in `notBudgeted`. */
  expenseActualMinor: bigint;
}

export interface MonthVsActual {
  lines: LineVsActual[];
  notBudgeted: NotBudgetedRow[];
  totals: CurrencyTotals[];
}

const byCreation = (a: BudgetLineRecord, b: BudgetLineRecord) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1);

/** The most specific line wins: a project's own line before the general one; income by customer, then by project. */
function outLineFor(lines: readonly BudgetLineRecord[], row: SpentRow): BudgetLineRecord | undefined {
  const same = lines.filter((l) => l.direction === 'OUT' && l.currency === row.currency && l.categoryId === row.categoryId);
  return (row.projectId ? same.find((l) => l.projectId === row.projectId) : undefined) ?? same.find((l) => l.projectId === null);
}

function inLineFor(lines: readonly BudgetLineRecord[], row: ReceivedRow): BudgetLineRecord | undefined {
  const same = lines.filter((l) => l.direction === 'IN' && l.currency === row.currency);
  return (
    (row.projectId ? same.find((l) => l.projectId === row.projectId && (l.customerId === null || l.customerId === row.customerId)) : undefined) ??
    (row.customerId ? same.find((l) => l.customerId === row.customerId && l.projectId === null) : undefined) ??
    same.find((l) => l.customerId === null && l.projectId === null)
  );
}

export function monthVsActual(input: { lines: readonly BudgetLineRecord[]; month: IsoMonth; months: readonly IsoMonth[]; spent: readonly SpentRow[]; received: readonly ReceivedRow[]; /** `yous`: the profiles a transfer has an actual for. */ paid?: { rows: readonly PaidRow[]; yous: ReadonlySet<string> } }): MonthVsActual {
  const { month, months } = input;
  // A line shows only in a month it plans something for: the yearly insurance is not in March.
  const present = input.lines.filter((l) => amountIn(l, month) > 0n).sort(byCreation);
  const actual = new Map<string, bigint>(present.map((l) => [l.id, 0n]));
  const loose = new Map<string, NotBudgetedRow>();
  const place = (line: BudgetLineRecord | undefined, amountMinor: bigint, counted: boolean, else_: Omit<NotBudgetedRow, 'totalMinor' | 'count'>) => {
    if (line) return void actual.set(line.id, actual.get(line.id)! + amountMinor);
    const key = `${else_.direction}|${else_.currency}|${else_.categoryId}|${else_.customerId}`;
    const row = loose.get(key) ?? { ...else_, totalMinor: 0n, count: 0 };
    loose.set(key, { ...row, totalMinor: row.totalMinor + amountMinor, count: row.count + (counted ? 1 : 0) });
  };
  for (const row of input.spent) place(outLineFor(present, row), row.amountMinor, !row.credit, { direction: 'OUT', currency: row.currency, categoryId: row.categoryId, customerId: null });
  for (const row of input.received) place(inLineFor(present, row), row.amountMinor, !row.refund, { direction: 'IN', currency: row.currency, categoryId: null, customerId: row.customerId });

  // Each withdrawal is on one line, the first that plans it; one nobody planned is on none (the list has it).
  for (const row of input.paid?.rows ?? []) {
    const line = present.find((l) => l.direction === 'TRANSFER' && l.organizationId === row.organizationId && l.transferProfileId === row.toProfileId && l.currency === row.currency);
    if (line) actual.set(line.id, actual.get(line.id)! + row.amountMinor);
  }
  const hasActual = (line: BudgetLineRecord) => line.direction !== 'TRANSFER' || (input.paid?.yous.has(line.transferProfileId!) ?? false);

  const lines = present.map((line): LineVsActual => ({
    line,
    group: line.direction === 'TRANSFER' ? 'transfers' : line.direction === 'IN' ? 'income' : isEveryMonth(line.amounts, months) ? 'everyMonth' : 'someMonths',
    budgetedMinor: amountIn(line, month),
    actualMinor: hasActual(line) ? actual.get(line.id)! : null,
  }));
  return { lines, notBudgeted: [...loose.values()].sort(byDirectionThenSize), totals: totalsOf(lines) };
}

function byDirectionThenSize(a: NotBudgetedRow, b: NotBudgetedRow): number {
  if (a.direction !== b.direction) return a.direction === 'OUT' ? -1 : 1;
  if (a.currency !== b.currency) return a.currency < b.currency ? -1 : 1;
  if (a.totalMinor !== b.totalMinor) return a.totalMinor > b.totalMinor ? -1 : 1;
  return (a.categoryId ?? a.customerId ?? '') < (b.categoryId ?? b.customerId ?? '') ? -1 : 1;
}

function totalsOf(lines: readonly LineVsActual[]): CurrencyTotals[] {
  const totals = new Map<string, CurrencyTotals>();
  for (const { line, budgetedMinor, actualMinor } of lines) {
    if (line.direction === 'TRANSFER') continue;
    const t = totals.get(line.currency) ?? { currency: line.currency, incomeBudgetedMinor: 0n, incomeActualMinor: 0n, expenseBudgetedMinor: 0n, expenseActualMinor: 0n };
    if (line.direction === 'IN') {
      t.incomeBudgetedMinor += budgetedMinor;
      t.incomeActualMinor += actualMinor!;
    } else {
      t.expenseBudgetedMinor += budgetedMinor;
      t.expenseActualMinor += actualMinor!;
    }
    totals.set(line.currency, t);
  }
  return [...totals.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
}

export interface CategoryGlimpse {
  categoryId: string | null;
  currency: string;
  budgetedMinor: bigint;
  actualMinor: bigint;
}

/** G1: the approved budget's figure per expense category and currency, a category's project lines added in. */
export function categoryGlimpses(month: MonthVsActual): CategoryGlimpse[] {
  const out = new Map<string, CategoryGlimpse>();
  for (const { line, budgetedMinor, actualMinor } of month.lines) {
    if (line.direction !== 'OUT') continue;
    const key = `${line.categoryId}|${line.currency}`;
    const g = out.get(key) ?? { categoryId: line.categoryId, currency: line.currency, budgetedMinor: 0n, actualMinor: 0n };
    out.set(key, { ...g, budgetedMinor: g.budgetedMinor + budgetedMinor, actualMinor: g.actualMinor + actualMinor! });
  }
  // The Expenses page shows the whole category, so a project's spending that no line covers counts too.
  for (const row of month.notBudgeted) {
    const key = `${row.categoryId}|${row.currency}`;
    const g = row.direction === 'OUT' ? out.get(key) : undefined;
    if (g) out.set(key, { ...g, actualMinor: g.actualMinor + row.totalMinor });
  }
  return [...out.values()];
}
