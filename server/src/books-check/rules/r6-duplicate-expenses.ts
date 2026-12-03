import { daysBetween } from '../../dates.js';
import { MATCH_DATE_WINDOW_DAYS, matchScore } from '../../expenses/similarity.js';
import type { SnapExpense } from '../types.js';
import { byAge, type DraftFinding } from './draft.js';

/**
 * R6 (plan D4): two expenses that look like one purchase: `similarity.matchScore` (same currency and amount, ≤ 3 days
 * apart) with a similar vendor. Keep the one with a receipt, else the older; delete the other. Always SUGGESTED. Never
 * an expense a bill posted, and never a pair that both carry a receipt (each is documented: two real purchases).
 * Bucketed by (currency, amount) and swept by date, so a profile is never compared pair by pair.
 */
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
        if (a.receiptIds.length > 0 && b.receiptIds.length > 0) continue;
        const m = matchScore({ amountMinor: a.amountMinor, currency: a.currency, occurredOn: a.occurredOn, vendor: a.vendor }, { amountMinor: b.amountMinor, currency: b.currency, occurredOn: b.occurredOn, vendor: b.vendor });
        if (!m.matches || m.vendorMatch !== 'similar') continue;
        const keep = a.receiptIds.length > 0 ? a : b.receiptIds.length > 0 ? b : [a, b].sort(byAge)[0]!;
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
