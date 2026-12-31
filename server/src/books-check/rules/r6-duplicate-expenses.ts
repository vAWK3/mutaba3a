import { daysBetween } from '../../dates.js';
import { MATCH_DATE_WINDOW_DAYS, matchScore } from '../../expenses/similarity.js';
import type { SnapExpense } from '../types.js';
import { byAge, type DraftFinding } from './draft.js';

/**
 * R6 (plan D4): two expenses that look like one purchase: `similarity.matchScore` (same currency and amount, ≤ 3 days
 * apart) with a similar vendor. Keep the one matched to a statement, else the one with a receipt, else the older. Always
 * SUGGESTED. Never an expense a bill posted. MUT-2819: a pair that both carry a picture is raised too, for the person to
 * compare side by side.
 * Bucketed by (currency, amount) and swept by date, so a profile is never compared pair by pair.
 */
/** The one of the two that has it, when exactly one does. */
function preferred(pair: readonly [SnapExpense, SnapExpense], has: (e: SnapExpense) => boolean): SnapExpense | null {
  const with_ = pair.filter(has);
  return with_.length === 1 ? with_[0]! : null;
}

export function r6Findings(expenses: readonly SnapExpense[]): DraftFinding[] {
  const buckets = new Map<string, SnapExpense[]>();
  for (const e of expenses) {
    if (e.billPosted) continue;
    const key = `${e.currency}|${e.amountMinor}`;
    buckets.set(key, [...(buckets.get(key) ?? []), e]);
  }
  const out: DraftFinding[] = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id));
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length && daysBetween(list[i]!.occurredOn, list[j]!.occurredOn) <= MATCH_DATE_WINDOW_DAYS; j += 1) {
        const [a, b] = [list[i]!, list[j]!];
        const m = matchScore({ amountMinor: a.amountMinor, currency: a.currency, occurredOn: a.occurredOn, vendor: a.vendor }, { amountMinor: b.amountMinor, currency: b.currency, occurredOn: b.occurredOn, vendor: b.vendor });
        if (!m.matches || m.vendorMatch !== 'similar') continue;
        const keep = preferred([a, b], (e) => (e.statementConfirmIds?.length ?? 0) > 0) ?? preferred([a, b], (e) => e.receiptIds.length > 0) ?? [a, b].sort(byAge)[0]!;
        const extra = keep === a ? b : a;
        const [x, y] = [a.id, b.id].sort();
        out.push({
          rule: 'R6',
          confidence: 'SUGGESTED',
          subjectKey: `R6:e:${x}:e:${y}`,
          subjectOn: extra.occurredOn,
          refs: { receiptIds: [], expenseIds: [keep.id, extra.id], candidates: [] },
          action: 'DELETE_EXTRA',
          actionArgs: { keepExpenseId: keep.id, deleteExpenseId: extra.id },
        });
      }
    }
  }
  return out;
}
