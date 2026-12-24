import type { DueItem } from '../../api/client';

/** MUT-2539: the filters of Income's page over this list, which is read whole, so they run here. */
export interface DueFilter {
  q?: string | undefined;
  customerId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

/** The items a filter keeps: the client's name, the entry's number or its amount hold the words; dates are the entry's. */
export function dueKept(item: Pick<DueItem, 'customerId' | 'date' | 'amount' | 'entry'>, clientName: string, { q, customerId, from, to }: DueFilter): boolean {
  const words = q?.trim().toLowerCase();
  if (customerId && item.customerId !== customerId) return false;
  if ((from && item.date < from) || (to && item.date > to)) return false;
  return !words || [clientName, item.entry.number, item.amount].some((v) => v.toLowerCase().includes(words));
}
