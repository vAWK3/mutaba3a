/**
 * MUT-1103 (epic MUT-1101, ADR-388, plan T11): gathers a tester's recap for GET /v1/billing. The counts come from one
 * grouped read per model (store.billing.pilotRecapCounts), the monthly meters from the payer's usage counters, Starter's
 * limits from the plan-limits store (never constants). Cached 10 minutes per person and Asia/Jerusalem day.
 */
import { todayIn } from '../dates.js';
import { ownedOrCoOwnedProfilesOf, profileTypeOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { userSubjectKey } from '../usage/subject.js';
import { limitsOf } from './plan-limits-store.js';
import { PLAN_FEATURES } from './plans.js';
import { PILOT_TIMEZONE } from './pilot-end.js';
import { recapMonths, recapOf, recapView, starterDropsOf, type PilotRecap, type PilotWindow } from './recap.js';

export const RECAP_CACHE_MS = 10 * 60 * 1000;

const cache = new WeakMap<object, Map<string, { at: number; recap: PilotRecap }>>();

/** The person's recap for their pilot window; `profiles` are the ones they created (already read by the caller). */
export async function pilotRecapFor(store: LedgerStore, userId: string, profiles: readonly Organization[], window: PilotWindow, now: Date): Promise<PilotRecap> {
  const perStore = cache.get(store) ?? new Map<string, { at: number; recap: PilotRecap }>();
  cache.set(store, perStore);
  const key = `${userId}:${todayIn(PILOT_TIMEZONE, now)}`;
  const hit = perStore.get(key);
  if (hit && now.getTime() - hit.at >= 0 && now.getTime() - hit.at < RECAP_CACHE_MS) return hit.recap;

  const months = recapMonths(window.from, window.to);
  const businesses = profiles.filter((p) => profileTypeOf(p) === 'BUSINESS');
  const [counted, counters, limits, owners] = await Promise.all([
    ownedOrCoOwnedProfilesOf(store, userId).then((all) => store.billing.pilotRecapCounts({ organizationIds: all.map((p) => p.id), from: window.from, to: window.to })),
    store.usage.countersFor(userSubjectKey(userId), months),
    limitsOf(store, now),
    businesses.length > 0 ? store.memberships.listOwnersOf(businesses.map((p) => p.id)) : Promise.resolve([]),
  ]);
  const meter = (month: string, name: 'DOCUMENTS' | 'SCANS' | 'AI_READS') => counters.find((c) => c.month === month && c.meter === name)?.count ?? 0;
  const partners = new Set(owners.filter((o) => o.userId !== userId).map((o) => o.userId)).size;
  const recap = recapOf(
    counted,
    window,
    starterDropsOf({
      months: months.map((m) => ({ documents: meter(m, 'DOCUMENTS'), scans: meter(m, 'SCANS'), aiReads: meter(m, 'AI_READS') })),
      businesses: businesses.length,
      partners,
      allocationApi: counted.allocation_api,
      starter: limits.starter,
      starterTaxAuthority: PLAN_FEATURES.starter.taxAuthority,
    }),
  );
  perStore.set(key, { at: now.getTime(), recap });
  return recap;
}

export { recapView };
