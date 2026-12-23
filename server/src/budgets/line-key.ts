import type { BudgetLineRecord } from '../repositories/ports.js';

type Keyed = Pick<BudgetLineRecord, 'direction' | 'currency' | 'categoryId' | 'customerId' | 'projectId' | 'transferProfileId'>;

/**
 * MUT-1515: what a line is about. A budget holds one live line per key, because what happened is matched to a line by it
 * (vs-actual.ts): two lines on one category and currency would leave nobody able to say which one the money belongs to.
 */
export function lineKey(l: Keyed): string {
  return l.direction === 'TRANSFER' ? `T|${l.transferProfileId}|${l.currency}` : `${l.direction}|${l.categoryId}|${l.customerId}|${l.projectId}|${l.currency}`;
}

/** The first of `added` whose key a live line (or an earlier one of `added`) already has; null when none does. */
export function duplicateOf<T extends Keyed>(live: readonly Keyed[], added: readonly T[]): T | null {
  const taken = new Set(live.map(lineKey));
  for (const line of added) {
    if (taken.has(lineKey(line))) return line;
    taken.add(lineKey(line));
  }
  return null;
}
