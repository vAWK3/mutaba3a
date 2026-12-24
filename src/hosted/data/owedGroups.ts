import type { Currency, Receivable } from '../api/client';
import { sumDecimals } from './reminderRules';

/** MUT-2212: the open Owed grouped by customer and currency, late first (Owed's By customer view). */
export interface OwedGroup {
  key: string;
  customerId: string;
  client: string;
  currency: Currency;
  count: number;
  late: number;
  outstanding: string;
  lastRemindedAt: string | null;
}

export function groupOwed(items: readonly Receivable[], names: ReadonlyMap<string, string>, walkInLabel = ''): OwedGroup[] {
  const groups = new Map<string, OwedGroup & { amounts: string[] }>();
  for (const r of items) {
    // MUT-409: dated ahead with no money on it, it isn't owed yet: the summaries leave it out, so the customer's total does too.
    if (r.status === 'PENDING') continue;
    const key = `${r.customerId}|${r.currency}`;
    const group = groups.get(key) ?? { key, customerId: r.customerId, client: r.walkIn ? walkInLabel : (names.get(r.customerId) ?? '—'), currency: r.currency, count: 0, late: 0, outstanding: '0.00', lastRemindedAt: r.lastRemindedAt ?? null, amounts: [] };
    group.count += 1;
    if (r.status === 'OVERDUE') group.late += 1;
    group.amounts.push(r.outstanding);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ amounts, ...g }) => ({ ...g, outstanding: sumDecimals(amounts) }))
    .sort((a, b) => b.late - a.late || a.client.localeCompare(b.client));
}

