import { useState } from 'react';
import type { Currency, HostedProfile } from '../api/client';
import { workableOrigins } from '../data/incomeAffordances';
import { useOpenEntriesFor } from '../data/incomeQueries';
import { allocateLumpSum, orderForSettle, type LumpSumAllocation, type OrderedCandidate } from '../data/lumpSumAllocation';
import { toSettleRow, type SettleRow } from './settleRows';

/** What Add income shows a client owing, and which of it the amount pays (IncomePays.tsx). */
export interface IncomePaysState {
  ordered: OrderedCandidate<SettleRow>[];
  selectedIds: ReadonlySet<string>;
  allocation: LumpSumAllocation;
  toggle: (id: string, on: boolean) => void;
}

const NONE = [] as const;

export function useIncomePays(profile: HostedProfile, input: { on: boolean; customerId: string; currency: Currency; amountMinor: number; today: string }): IncomePaysState {
  const { on, customerId, currency, amountMinor, today } = input;
  const open = useOpenEntriesFor(profile.id, customerId, currency, on ? workableOrigins(profile) : NONE);
  // The choice belongs to one client and currency: another one starts it over.
  const scope = `${customerId}:${currency}`;
  const [picked, setPicked] = useState<{ scope: string; ids: ReadonlySet<string> } | null>(null);
  const ordered = on && customerId ? orderForSettle((open.data?.items ?? []).map(toSettleRow), today) : [];
  const due = ordered.filter((o) => !o.future).map((o) => o.entry);
  const fits = amountMinor > 0 && amountMinor <= due.reduce((sum, r) => sum + r.outstandingMinor, 0);
  const byDefault = fits ? allocateLumpSum(amountMinor, due).allocations.map((a) => a.receivableId) : [];
  const selectedIds = picked?.scope === scope ? picked.ids : new Set(byDefault);
  const selected = ordered.filter((o) => selectedIds.has(o.entry.id));
  const allocation = allocateLumpSum(
    amountMinor,
    selected.map((o) => o.entry),
    { futureIds: new Set(selected.filter((o) => o.future).map((o) => o.entry.id)) },
  );
  const toggle = (id: string, checked: boolean) => {
    const ids = new Set(selectedIds);
    if (checked) ids.add(id);
    else ids.delete(id);
    setPicked({ scope, ids });
  };
  return { ordered, selectedIds: new Set(selected.map((o) => o.entry.id)), allocation, toggle };
}
