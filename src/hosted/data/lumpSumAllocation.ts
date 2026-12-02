/**
 * MUT-1025 (MUT-85 D2/D3, ADR-372): how one payment is split across a client's Owed entries. Pure, no React: the
 * portal's Record payment drawer uses it, MUT-412's apply mode reuses it with `allowRemainder`, and the phone's
 * MUT-411 sheet mirrors it with the same golden table (`__tests__/lumpSumAllocation.test.ts`).
 *
 * Minor-unit integers only, one currency per call (the caller never mixes them). The server validates the exact
 * allocation set it receives and never re-allocates, so this is the only place the split is decided.
 */

export interface SettleCandidate {
  id: string;
  outstandingMinor: number;
  paidMinor: number;
  creditedMinor: number;
  /** ISO day. */
  dueDate: string;
  /** ISO day. */
  postingDate: string;
}

export interface OrderedCandidate<T extends SettleCandidate> {
  entry: T;
  /** Not owed yet (MUT-392): dated after today with nothing paid or credited. Listed last, unselected by default. */
  future: boolean;
}

export interface AllocationLine {
  receivableId: string;
  amountMinor: number;
}

export interface LumpSumAllocation {
  /** Only rows that receive money, in order; a zero allocation never leaves the drawer (DR5). */
  allocations: AllocationLine[];
  /** Rows the amount pays in full. */
  settledIds: string[];
  /** The one row reached only partly, if any. */
  partialId: string | null;
  /** The partial row when it is a future entry (its rest counts as owed from today, DR13). */
  futurePartialId: string | null;
  /** More than the selected rows owe (blocks a lump sum, MUT-6 D1). Zero with `allowRemainder`. */
  excessMinor: number;
  /** What stays unapplied (MUT-412's apply only, `allowRemainder`). Zero otherwise. */
  leftoverMinor: number;
}

export interface AllocateOptions {
  /** MUT-412: applying received money may leave the rest unapplied instead of blocking. */
  allowRemainder?: boolean;
  /** Ids of the future rows among `orderedSelected`, so a partial one is reported as `futurePartialId`. */
  futureIds?: ReadonlySet<string>;
}

/** Oldest first: due date, then posting date, then id (the server's `oldestFirst`, so both sides agree). */
function oldestFirst(a: SettleCandidate, b: SettleCandidate): number {
  if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  if (a.postingDate !== b.postingDate) return a.postingDate < b.postingDate ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function isFutureEntry(entry: SettleCandidate, today: string): boolean {
  return entry.postingDate > today && entry.paidMinor === 0 && entry.creditedMinor === 0;
}

/** Entries that count today first, oldest first; then the future ones, oldest first. Only rows still owing. */
export function orderForSettle<T extends SettleCandidate>(entries: readonly T[], today: string): OrderedCandidate<T>[] {
  const owing = entries.filter((e) => e.outstandingMinor > 0);
  const due = owing.filter((e) => !isFutureEntry(e, today)).sort(oldestFirst);
  const future = owing.filter((e) => isFutureEntry(e, today)).sort(oldestFirst);
  return [...due.map((entry) => ({ entry, future: false })), ...future.map((entry) => ({ entry, future: true }))];
}

/** Fills the selected rows in the order given; the last one reached may be partial. */
export function allocateLumpSum(
  amountMinor: number,
  orderedSelected: readonly Pick<SettleCandidate, 'id' | 'outstandingMinor'>[],
  { allowRemainder = false, futureIds }: AllocateOptions = {},
): LumpSumAllocation {
  let remaining = Math.max(0, Math.trunc(amountMinor));
  const allocations: AllocationLine[] = [];
  const settledIds: string[] = [];
  let partialId: string | null = null;
  for (const row of orderedSelected) {
    if (remaining === 0) break;
    if (row.outstandingMinor <= 0) continue;
    const take = Math.min(remaining, row.outstandingMinor);
    allocations.push({ receivableId: row.id, amountMinor: take });
    remaining -= take;
    if (take === row.outstandingMinor) settledIds.push(row.id);
    else partialId = row.id;
  }
  return {
    allocations,
    settledIds,
    partialId,
    futurePartialId: partialId !== null && futureIds?.has(partialId) ? partialId : null,
    excessMinor: allowRemainder ? 0 : remaining,
    leftoverMinor: allowRemainder ? remaining : 0,
  };
}

/** What one row shows under its title (DR5): paid in full, partly, not reached, or skipped (unselected). */
export type RowOutcome =
  | { kind: 'full' }
  | { kind: 'partial'; nowMinor: number; leftMinor: number }
  | { kind: 'futurePartial'; nowMinor: number; restMinor: number }
  | { kind: 'notReached' }
  | { kind: 'skipped' };

export function rowOutcome(row: Pick<SettleCandidate, 'id' | 'outstandingMinor'>, selected: boolean, allocation: LumpSumAllocation): RowOutcome {
  if (!selected) return { kind: 'skipped' };
  const now = allocation.allocations.find((a) => a.receivableId === row.id)?.amountMinor ?? 0;
  if (now === 0) return { kind: 'notReached' };
  if (now >= row.outstandingMinor) return { kind: 'full' };
  const left = row.outstandingMinor - now;
  return allocation.futurePartialId === row.id ? { kind: 'futurePartial', nowMinor: now, restMinor: left } : { kind: 'partial', nowMinor: now, leftMinor: left };
}
