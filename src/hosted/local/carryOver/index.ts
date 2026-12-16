import type { LocalSnapshotMaps } from '../../../../server/src/repositories/memory.js';

/** What a carry-over brings, per kind (MUT-291 §3.6), for its summary and the `done` message to the old page. */
export interface CarryOverCounts {
  businesses: number;
  clients: number;
  projects: number;
  income: number;
  payments: number;
  expenses: number;
  receipts: number;
  conversions: number;
}

export function countsOf(maps: LocalSnapshotMaps): CarryOverCounts {
  const live = <T extends { deletedAt?: Date | null }>(m: Map<string, T>) => [...m.values()].filter((r) => !r.deletedAt).length;
  return {
    businesses: [...maps.orgs.values()].filter((o) => !o.personalOwnerUserId).length,
    clients: maps.custs.size,
    projects: maps.projs.size,
    income: live(maps.recs),
    payments: [...maps.pays.values()].filter((p) => p.status === 'POSTED').length,
    expenses: live(maps.exps),
    receipts: [...maps.expReceipts.values()].filter((r) => !r.deletedAt && r.status === 'READY').length,
    conversions: live(maps.convs),
  };
}
