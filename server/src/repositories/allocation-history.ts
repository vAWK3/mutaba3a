import type { AllocationHistoryRow, AllocationRecord } from './ports.js';

/** MUT-2836: the stores' rows as `allocationHistory` answers them. A release and the credit note that made it share one instant. */
export function allocationHistoryOf(rows: ReadonlyArray<AllocationRecord & { bouncedOn: string | null }>, creditNotesAt: readonly Date[]): AllocationHistoryRow[] {
  const notes = new Set(creditNotesAt.map((at) => at.getTime()));
  return rows.map((a) => ({ paymentId: a.paymentId, receivableId: a.receivableId, amountMinor: a.amountMinor, createdAt: a.createdAt, releasedAt: a.releasedAt ?? null, byCreditNote: !!a.releasedAt && notes.has(a.releasedAt.getTime()), bouncedOn: a.bouncedOn }));
}
