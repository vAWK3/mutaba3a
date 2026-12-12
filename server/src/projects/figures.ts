import type { IsoDate } from '../dates.js';
import { formatMoney, type Currency } from '../money.js';
import type { ExpenseRecord, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { bucketize, countsOn, unallocatedOf } from '../summaries/compute.js';

/**
 * MUT-1456 (ADR-475, amends ADR-218 decision 1): a project's figures per currency, never summed or converted (ADR-004).
 * - income: what was billed on the project (its Owed counted on `today`, net of credits) plus the part of its
 *   Received no Owed holds (a no-customer project's income is its Received); null when the currency has neither,
 *   so a client shows Expenses only for a cost-only currency;
 * - expenses: its approved expenses;
 * - left: income − expenses (null with income);
 * - owed: its Owed still outstanding.
 */
export interface ProjectCurrencyFigures {
  currency: Currency;
  incomeMinor: bigint | null;
  expensesMinor: bigint;
  leftMinor: bigint | null;
  owedMinor: bigint;
}

export interface ProjectEntriesForFigures {
  receivables: readonly ReceivableRecord[];
  /** POSTED payments that name the project or are allocated to it; only their unallocated part counts here. */
  payments: readonly PaymentRecord[];
  /** Approved expenses on the project, and (MUT-1810) supplier credits on them as negative rows. */
  expenses: ReadonlyArray<Pick<ExpenseRecord, 'currency' | 'amountMinor'>>;
  /** Owed rows a correction replaced (summaries/compute.ts `superseded`): they carry no figure. */
  superseded?: ReadonlySet<string>;
}

export function projectFiguresByCurrency(entries: ProjectEntriesForFigures, today: IsoDate): ProjectCurrencyFigures[] {
  const counted = entries.receivables.filter((r) => countsOn(r, today) && !entries.superseded?.has(r.id));
  const posted = entries.payments.filter((p) => p.status === 'POSTED');
  const currencies = [...new Set([...counted.map((r) => r.currency), ...posted.map((p) => p.currency), ...entries.expenses.map((e) => e.currency)])].sort();
  return currencies.map((currency) => {
    const owedRows = counted.filter((r) => r.currency === currency);
    const received = posted.filter((p) => p.currency === currency);
    const billed = owedRows.reduce((sum, r) => sum + r.grossMinor - r.creditedMinor, 0n);
    const incomeMinor = owedRows.length + received.length > 0 ? billed + unallocatedOf(received).amount : null;
    const expensesMinor = entries.expenses.filter((e) => e.currency === currency).reduce((sum, e) => sum + e.amountMinor, 0n);
    return {
      currency: currency as Currency,
      incomeMinor,
      expensesMinor,
      leftMinor: incomeMinor === null ? null : incomeMinor - expensesMinor,
      owedMinor: bucketize(owedRows, today).outstanding,
    };
  });
}

export function serializeProjectCurrencyFigures(f: ProjectCurrencyFigures) {
  const fmt = (minor: bigint) => formatMoney({ minor, currency: f.currency });
  return {
    currency: f.currency,
    income: f.incomeMinor === null ? null : fmt(f.incomeMinor),
    expenses: fmt(f.expensesMinor),
    left: f.leftMinor === null ? null : fmt(f.leftMinor),
    owed: fmt(f.owedMinor),
  };
}
