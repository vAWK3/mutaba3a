import { lookbackStart, readMoney } from '../budgets/read.js';
import { LOOKBACK_MONTHS } from '../budgets/suggest.js';
import { monthOf, type IsoDate } from '../dates.js';
import { presetKeyForName } from '../expenses/presets.js';
import { paidToYouByMonth } from '../own-withdrawals/income.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { readMonths } from './months.js';
import { suggestRegular, type RegularFacts } from './rules.js';

/** The same income or cost, however it was added. */
const sameThing = (a: RegularFacts, b: RegularFacts) =>
  a.kind === b.kind && a.currency === b.currency && (a.kind === 'PAY_YOURSELF' || (a.kind === 'INCOME' ? a.customerId === b.customerId : a.vendorId !== null || b.vendorId !== null ? a.vendorId === b.vendorId : a.categoryId !== null && a.categoryId === b.categoryId));

/** MUT-2462: a person's regular items, what was logged up to today, and what is still to suggest from it. `ownPay`: Pay yourself is on (MUT-2452), so it is their income. */
export async function readRegular(store: LedgerStore, you: Organization, userId: string, today: IsoDate, ownPay: boolean) {
  const month = monthOf(today);
  const from = lookbackStart(month, LOOKBACK_MONTHS);
  const [items, dismissed, money, paidToYou, categories] = await Promise.all([
    store.regularItems.list(you.id),
    store.regularItems.dismissed(you.id),
    readMoney(store, you.id, from, today),
    ownPay ? paidToYouByMonth(store, userId, from, today) : [],
    store.expenseCategories.list(you.id, { includeArchived: true }),
  ]);
  const typed = new Map(categories.map((k) => [k.id, k.name]));
  /** Added or put away. */
  const gone = new Set([...dismissed, ...items.flatMap((i) => (i.suggestionKey === null ? [] : [i.suggestionKey]))]);
  const suggestions = suggestRegular({ currentMonth: month, ...money, paidToYou, presetKeyOf: (id) => presetKeyForName(typed.get(id) ?? '') }).filter((s) => !gone.has(s.key) && !items.some((i) => sameThing(i, s)));
  const { answers, questions } = await readMonths(store, you, userId, items, today);
  return { month, items, suggestions, gone, categories, questions, logged: { ...money, paidToYou, answers } };
}
