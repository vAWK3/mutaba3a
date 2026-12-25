import { monthOf, type IsoMonth } from '../dates.js';
import { currencyExponent, type Currency } from '../money.js';
import type { LedgerStore, SavingsGoalRecord } from '../repositories/ports.js';

/** What the goal paid of its purchase: all that was saved, up to the expense. Nothing once the expense is gone. */
export async function coveredBy(store: Pick<LedgerStore, 'expenses'>, youId: string, goal: SavingsGoalRecord, savedMinor: bigint): Promise<{ currency: string; minor: bigint; month: IsoMonth } | null> {
  const expense = goal.boughtExpenseId ? await store.expenses.getById(youId, goal.boughtExpenseId) : null;
  if (!expense) return null;
  const inItsCurrency = goal.boughtRate ? BigInt(Math.floor(Number(savedMinor) * Number(goal.boughtRate.rate) * 10 ** (currencyExponent(expense.currency as Currency) - currencyExponent(goal.currency as Currency)))) : savedMinor;
  // The expense's currency was changed after it was linked: there is no rate to say what was covered.
  const minor = !goal.boughtRate && expense.currency !== goal.currency ? 0n : inItsCurrency < expense.amountMinor ? inItsCurrency : expense.amountMinor;
  return { currency: expense.currency, minor, month: monthOf(expense.occurredOn) };
}
