import { isIsoDate, type IsoDate } from '../dates.js';
import { formatMoney, type Currency } from '../money.js';
import type { PaymentAccountKind, StatementChoiceRecord, StatementConfirmCounts, StatementConfirmEntry } from '../repositories/ports.js';
import { paidWithForAccount } from '../payment-accounts/rules.js';
import { rowKeyHash, type RowResult } from './suggest.js';
import type { StatementReading } from './types.js';

/**
 * MUT-1135 (epic MUT-790): what Confirm writes for each row of a reviewed statement, worked out from the reading, the
 * suggestions and the person's stored choices (the choice wins). Pure: the route hands everything in, the store writes
 * the result in one transaction (`bankStatementReads.confirm`).
 *
 * Money keeps the bank's amount and currency (ADR-004), never converted. A row is signed from the account holder's
 * side, so money out becomes a positive expense, money in an income, and money in taken as an expense a negative
 * (refund) expense. A purchase in another currency records the charged amount and notes what was spent; an instalment
 * notes which payment it is. Nothing here is logged.
 */

export type ConfirmRefusalReason = 'SIGN_REQUIRED' | 'CHOICE_NOT_ALLOWED' | 'INCOME_NOT_ALLOWED' | 'LINK_REQUIRED';

export interface ConfirmRefusal {
  rowKey: string;
  reason: ConfirmRefusalReason;
}

export interface ConfirmPlan {
  entries: StatementConfirmEntry[];
  counts: StatementConfirmCounts;
  /** Every category and client the entries name, for the route to check they are still the profile's. */
  categoryIds: string[];
  customerIds: string[];
}

export interface ConfirmPlanOptions {
  /** Malafat feeds this profile's income: a statement row can't become one. */
  malafat: boolean;
  requestId: string | null;
  /**
   * MUT-1472 (ADR-482): the account the statement is from. Its expense rows are paid with the statement's kind (a card
   * statement's by CARD, a bank statement's by BANK) and name the account; income rows name it when it is a bank
   * account (money in lands in one). Absent: an older caller, nothing changes.
   */
  account?: { kind: PaymentAccountKind | null; id: string | null };
}

/** One row of the reading, signed or not. */
interface PlanRow {
  rowKey: string;
  date: string;
  description: string;
  /** Unsigned, in minor units of `currency`. */
  amountMinor: bigint;
  currency: Currency;
  /** 1 money in, -1 money out, null when the reader could not tell. */
  direction: 1 | -1 | null;
  original: { amountMinor: string; currency: Currency } | null;
  installment: { number: number; of: number } | null;
}

function rowsOf(reading: StatementReading): PlanRow[] {
  return [
    ...reading.transactions.map((t): PlanRow => {
      const signed = BigInt(t.amountMinor);
      return { rowKey: t.rowKey, date: t.date, description: t.description, amountMinor: signed < 0n ? -signed : signed, currency: t.currency, direction: signed < 0n ? -1 : 1, original: t.original, installment: t.installment };
    }),
    ...(reading.undecided ?? []).map((u): PlanRow => ({ rowKey: u.rowKey, date: u.date, description: u.description, amountMinor: BigInt(u.amountMinor), currency: u.currency, direction: null, original: null, installment: null })),
  ];
}

/** What the person keeps of the statement on an expense: the original price and the instalment, figures only. */
export function statementNote(row: Pick<PlanRow, 'original' | 'installment'>): string | null {
  const parts: string[] = [];
  if (row.original) parts.push(`${formatMoney({ minor: BigInt(row.original.amountMinor), currency: row.original.currency })} ${row.original.currency}`);
  if (row.installment) parts.push(`${row.installment.number}/${row.installment.of}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** YYYY-MM of the statement: its own date, else its latest row, else null (the caller uses the month it was confirmed in). */
export function statementMonthOf(reading: StatementReading): string | null {
  if (reading.statementDate && isIsoDate(reading.statementDate)) return reading.statementDate.slice(0, 7);
  const dates = rowsOf(reading).map((r) => r.date).filter((d) => isIsoDate(d)).sort();
  return dates.at(-1)?.slice(0, 7) ?? null;
}

/** An expense or income's text: the bank's description, as the person may have rewritten it (at most 200 characters). */
const textOf = (row: PlanRow, choice: StatementChoiceRecord | undefined) => (choice?.description ?? row.description).trim().slice(0, 200) || null;

export function planConfirm(
  reading: StatementReading,
  results: ReadonlyMap<string, RowResult>,
  choices: ReadonlyMap<string, StatementChoiceRecord>,
  options: ConfirmPlanOptions,
): { kind: 'plan'; plan: ConfirmPlan } | { kind: 'refused'; refusal: ConfirmRefusal } {
  const entries: StatementConfirmEntry[] = [];
  const counts: StatementConfirmCounts = { addedExpense: 0, addedIncome: 0, linked: 0, skipped: 0, duplicates: 0 };
  const categoryIds = new Set<string>();
  const customerIds = new Set<string>();
  for (const row of rowsOf(reading)) {
    const suggestion = results.get(row.rowKey)?.suggestion ?? { choice: 'SKIP' as const, reason: null };
    const choice = choices.get(row.rowKey);
    const decided = choice?.choice ?? suggestion.choice;
    const rowKeySha256 = rowKeyHash(row.rowKey);
    const direction = row.direction ?? (choice?.sign === 'IN' ? 1 : choice?.sign === 'OUT' ? -1 : null);
    const refuse = (reason: ConfirmRefusalReason) => ({ kind: 'refused' as const, refusal: { rowKey: row.rowKey, reason } });
    if (decided === 'SKIP') {
      entries.push({ kind: 'skip', rowKeySha256 });
      counts.skipped += 1;
      if (suggestion.reason === 'dup') counts.duplicates += 1;
      continue;
    }
    if (direction === null) return refuse('SIGN_REQUIRED');
    const occurredOn = (choice?.occurredOn ?? row.date) as IsoDate;
    if (decided === 'LINK') {
      if (direction !== -1) return refuse('CHOICE_NOT_ALLOWED');
      const link = choice ? choice.link : suggestion.link;
      if (!link) return refuse('LINK_REQUIRED');
      entries.push({ kind: 'link', rowKeySha256, expenseId: link.id });
      counts.linked += 1;
      continue;
    }
    if (decided === 'INCOME') {
      if (direction !== 1) return refuse('CHOICE_NOT_ALLOWED');
      if (options.malafat) return refuse('INCOME_NOT_ALLOWED');
      const customerId = choice?.customerId ?? (suggestion.choice === 'INCOME' ? (suggestion.customerId ?? null) : null);
      if (customerId) customerIds.add(customerId);
      entries.push({
        kind: 'income',
        rowKeySha256,
        income: {
          customerId, projectId: null, currency: row.currency, amountMinor: row.amountMinor, receivedOn: occurredOn, method: 'BANK', notes: textOf(row, choice), requestId: options.requestId,
          ...(options.account?.id && options.account.kind === 'BANK' ? { paymentAccountId: options.account.id } : {}),
        },
      });
      counts.addedIncome += 1;
      continue;
    }
    // EXPENSE: money out is spent; money in taken as an expense is money back (a negative expense).
    const categoryId = choice?.categoryId ?? (suggestion.choice === 'EXPENSE' ? (suggestion.categoryId ?? null) : null);
    if (categoryId) categoryIds.add(categoryId);
    entries.push({
      kind: 'expense',
      rowKeySha256,
      expense: {
        occurredOn,
        amountMinor: direction === -1 ? row.amountMinor : -row.amountMinor,
        currency: row.currency,
        title: null,
        // The vendor as the bank printed it; MUT-254's linking resolves it to a vendor later (vendorId stays null here).
        vendor: textOf(row, choice),
        categoryId,
        customerId: null,
        projectId: null,
        notes: statementNote(row),
        vatTreatment: null,
        vatRateBasisPoints: null,
        netMinor: null,
        vatMinor: null,
        allocationNumber: null,
        ...(options.account?.kind ? { paidWith: paidWithForAccount(options.account.kind) } : {}),
        ...(options.account?.id ? { paymentAccountId: options.account.id } : {}),
      },
    });
    counts.addedExpense += 1;
  }
  return { kind: 'plan', plan: { entries, counts, categoryIds: [...categoryIds], customerIds: [...customerIds] } };
}
