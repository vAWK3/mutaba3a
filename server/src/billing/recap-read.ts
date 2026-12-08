/**
 * MUT-1103 (epic MUT-1101, ADR-388, plan T11): gathers a tester's recap for GET /v1/billing. The counts come from one
 * grouped read per model (store.billing.pilotRecapCounts), the monthly meters from the payer's usage counters, Starter's
 * limits from the plan-limits store (never constants). Cached 10 minutes per person and Asia/Jerusalem day.
 */
import { todayIn } from '../dates.js';
import { canCoOwn, ownedOrCoOwnedProfilesOf, profileOwnerOf, profileTypeOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { userSubjectKey } from '../usage/subject.js';
import { limitsOf } from './plan-limits-store.js';
import { PLAN_FEATURES } from './plans.js';
import { PILOT_TIMEZONE, pilotStageOf, type PilotStage } from './pilot-end.js';
import { PILOT_ENDED_SHOWN_DAYS, payingNow } from './pilot.js';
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

/** MUT-1215: a co-owner's view of the creator's pilot: the recap of the businesses they share, the pilot's end and stage. */
export interface SharedPilotRecap {
  recap: PilotRecap;
  cohort: string;
  endsAt: Date;
  stage: PilotStage | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * MUT-1215 (ADR-440, MUT-1107's gap): a co-owner has no pilot grant of their own, so GET /v1/billing gave them no recap.
 * Their `sharedPilotRecap` is the creator's pilot (the not-revoked grant that ends last, shown while it runs and for
 * PILOT_ENDED_SHOWN_DAYS after, never once the creator pays or another live grant covers them) counted over the
 * businesses the two share, from the creator's first pilot grant to now or to the end. No creator's own other
 * businesses, no Starter drops (those are the creator's meters). Several creators: the pilot that ends last. Null when none.
 */
export async function sharedPilotRecapFor(store: LedgerStore, userId: string, now: Date): Promise<SharedPilotRecap | null> {
  const shared = (await ownedOrCoOwnedProfilesOf(store, userId)).filter((p) => canCoOwn(p) && profileOwnerOf(p) !== null && profileOwnerOf(p) !== userId);
  const byCreator = new Map<string, Organization[]>();
  for (const p of shared) byCreator.set(profileOwnerOf(p)!, [...(byCreator.get(profileOwnerOf(p)!) ?? []), p]);
  let best: { creatorId: string; cohort: string; from: Date; endsAt: Date; createdAt: Date } | null = null;
  for (const creatorId of byCreator.keys()) {
    const facts = await store.billing.factsFor({ ownerUserIds: [creatorId], organizationIds: [] });
    if (payingNow(facts.subscriptions.filter((s) => s.userId === creatorId), now)) continue;
    const own = facts.grants.filter((g) => g.userId === creatorId && g.tier !== 'ACCOUNTANT');
    if (own.some((g) => g.cohort === null && g.revokedAt === null && (g.expiresAt === null || g.expiresAt > now))) continue;
    const pilots = own.filter((g) => g.cohort !== null);
    const series = pilots
      .filter((g) => g.revokedAt === null && g.expiresAt !== null)
      .sort((a, b) => b.expiresAt!.getTime() - a.expiresAt!.getTime() || b.createdAt.getTime() - a.createdAt.getTime())[0];
    if (!series || now.getTime() - series.expiresAt!.getTime() > PILOT_ENDED_SHOWN_DAYS * DAY_MS) continue;
    if (best && best.endsAt >= series.expiresAt!) continue;
    best = { creatorId, cohort: series.cohort!, from: new Date(Math.min(...pilots.map((g) => g.createdAt.getTime()))), endsAt: series.expiresAt!, createdAt: series.createdAt };
  }
  if (!best) return null;
  const to = now < best.endsAt ? now : best.endsAt;
  const window = { from: best.from, to: to < best.from ? best.from : to };
  const key = `shared:${userId}:${best.creatorId}:${todayIn(PILOT_TIMEZONE, now)}`;
  const perStore = cache.get(store) ?? new Map<string, { at: number; recap: PilotRecap }>();
  cache.set(store, perStore);
  const hit = perStore.get(key);
  let recap: PilotRecap;
  if (hit && now.getTime() - hit.at >= 0 && now.getTime() - hit.at < RECAP_CACHE_MS) recap = hit.recap;
  else {
    const counted = await store.billing.pilotRecapCounts({ organizationIds: byCreator.get(best.creatorId)!.map((p) => p.id), from: window.from, to: window.to });
    recap = recapOf(counted, window, []);
    perStore.set(key, { at: now.getTime(), recap });
  }
  return { recap, cohort: best.cohort, endsAt: best.endsAt, stage: pilotStageOf({ createdAt: best.createdAt, endsAt: best.endsAt }, now) };
}

export { recapView };
