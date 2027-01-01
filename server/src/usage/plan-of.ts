import { entitlementsFor } from '../billing/coverage.js';
import { SUITE_CATALOG } from '../billing/engine/catalog.js';
import { PLAN_LIMIT_KEYS } from '../platform/entitlements/catalog.js';
import type { OrganizationLineFact, PackedLimit } from '../billing/entitlement.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import type { LimitsTable } from '../billing/plan-limits.js';
import { currentPlanOf, FREE_PLAN, PAID_HARD_CAP_PLANS, planOfTier } from '../billing/plans.js';
import { ownedProfilesOf, profileOwnerOf } from '../personal-profile.js';
import type { LedgerStore, Organization, UsageStamp } from '../repositories/ports.js';
import { doorOf, type DoorPrincipal, type UsagePlan } from './kinds.js';
import { subjectKeyOf, userIdOfSubject } from './subject.js';
import { giftAvailable, giftCovers, NO_GIFT } from './gift.js';
import { usageMonthOf } from './month.js';
import { payerLimitsOf } from '../billing/pilot-allowance.js';
import { malafatCovered } from '../billing/malafat-cover.js';

type PlanStore = Pick<LedgerStore, 'billing' | 'memberships' | 'organizations' | 'integrations' | 'planLimits'>;

/**
 * MUT-735 (ADR-281, eng review #17): the payer's plan for an action on `organization`. The counter is the payer's, so
 * the plan is too: `currentPlanOf` over the payer's own profiles (not the actor's: a co-owner's entitlements are their
 * own), from one `entitlementsFor` read. A profile whose entitlement source is MALAFAT is `malafat` (ADR-160 decision
 * 4: never capped). Run only on metered actions, whether or not BILLING_GATE is on.
 */
export async function payerPlanOf(store: PlanStore, organization: Organization, now: Date, options: { paidOnly?: boolean } = {}): Promise<UsagePlan> {
  const owner = profileOwnerOf(organization);
  const owned = owner ? await ownedProfilesOf(store, owner) : [];
  const profiles = owned.some((p) => p.id === organization.id) ? owned : [...owned, organization];
  const withMalafat = await Promise.all(
    profiles.map(async (p) => ({ organization: p, malafatConnected: (await store.integrations.findByOrganizationAndProvider(p.id, 'MALAFAT'))?.status === 'CONNECTED' })),
  );
  const entitlements = await entitlementsFor(store, withMalafat, now);
  const its = entitlements.get(organization.id);
  if (its?.source === 'MALAFAT') return 'malafat';
  // MUT-2630: a business with its own line has that line's plan, and lends it to nothing else of its owner's.
  // MUT-2855: one that waits has none of its own: its owner's, read below.
  if (its?.source === 'ORGANIZATION' && !its.waits) return planOfTier(its.tier!);
  for (const [id, e] of entitlements) if (e.source === 'ORGANIZATION') entitlements.delete(id);
  const payerOwn = owner ? owned.map((p) => entitlements.get(p.id)!) : [its!];
  // MUT-1060 (D9): `paidOnly` reads a running trial as no plan (a trial sees the books check's counts, not its findings).
  return currentPlanOf(payerOwn.filter(Boolean).filter((e) => !options.paidOnly || e.source !== 'TRIAL')) ?? 'none';
}

/**
 * MUT-731 (ADR-284): a person's own plan (`currentPlanOf` over the profiles they created), for the stock limits they
 * hit as themselves: a new business, a partner. `none` when nothing covers them.
 */
export async function personPlanOf(store: PlanStore, userId: string, now: Date): Promise<UsagePlan> {
  const owned = await ownedProfilesOf(store, userId);
  if (owned.length === 0) return 'none';
  const withMalafat = await Promise.all(
    owned.map(async (p) => ({ organization: p, malafatConnected: (await store.integrations.findByOrganizationAndProvider(p.id, 'MALAFAT'))?.status === 'CONNECTED' })),
  );
  const entitlements = [...(await entitlementsFor(store, withMalafat, now)).values()];
  // MUT-2630: a line pays for its business alone; with only those, the person is on Starter.
  const own = entitlements.filter((e) => e.source !== 'ORGANIZATION');
  return currentPlanOf(own) ?? (own.length < entitlements.length ? FREE_PLAN : 'none');
}

/**
 * The stamp a metered action carries: who pays, their plan, the door, the actor. Anything Malafat writes (an API key,
 * a delegated call, a profile whose writer of record is Malafat) is plan `malafat`, never capped (eng review #7).
 */
export async function usageStampFor(
  store: PlanStore,
  action: { organization: Organization; principal: DoorPrincipal; actorUserId: string | null; writerOfRecord?: 'MALAFAT' | null },
  now: Date,
): Promise<UsageStamp> {
  const door = doorOf(action.principal);
  // MUT-2812: Malafat's own sync (an API key) is never refused, paid or not. Its people are, once the business pays for itself.
  const byMalafat = action.principal.kind === 'apiKey' || ((door === 'MALAFAT' || action.writerOfRecord === 'MALAFAT') && (!store.billing.malafatPays || (await malafatCovered(store, [action.organization.id], now)).has(action.organization.id)));
  const own = byMalafat ? null : await ownLineMeterOf(store, action.organization, now);
  if (own) return { ...own, door, actorUserId: action.actorUserId };
  const plan = byMalafat ? 'malafat' : await payerPlanOf(store, action.organization, now);
  const subjectKey = subjectKeyOf(action.organization);
  const caps = await capRuleOf(store, subjectKey, plan, now);
  const limits = await payerLimitsOf(store, userIdOfSubject(subjectKey), plan, now);
  return { subjectKey, plan, door, actorUserId: action.actorUserId, ...(caps ? { caps } : {}), limits };
}

/**
 * MUT-2630 / MUT-2634: a business that pays with a line of its own is counted on its own, against its plan's limits
 * with its packs added. Null for every other profile: the payer's meters (ADR-281). The over-cap gift is the person's,
 * so it lifts nothing here.
 */
export async function ownLineMeterOf(store: PlanStore & Pick<LedgerStore, 'planLimits'>, organization: Organization, now: Date): Promise<Pick<UsageStamp, 'subjectKey' | 'plan' | 'caps' | 'limits'> | null> {
  const { lines } = await store.billing.factsFor({ ownerUserIds: [], organizationIds: [organization.id] });
  const line = lines?.find((l) => l.organizationId === organization.id && l.movedFrom === undefined);
  if (!line) return null;
  const entitlement = (await entitlementsFor(store, [{ organization, malafatConnected: false }], now)).get(organization.id);
  if (entitlement?.source !== 'ORGANIZATION') return null;
  const plan = planOfTier(entitlement.tier!);
  const table = await limitsOf(store, now);
  const limits = Object.hasOwn(table, plan) ? lineTable(table, plan as keyof LimitsTable, line.packs) : table;
  const caps = store.billing.paidHardCaps && PAID_HARD_CAP_PLANS.has(plan) ? { paidHardCaps: true, giftMeter: null, giftAvailable: false } : undefined;
  return { subjectKey: `org:${organization.id}`, plan, limits, ...(caps ? { caps } : {}) };
}

/** What the catalog's Pro line includes (MUT-2634): more than the person-wide Solo row, which stays as it was. */
const LINE_GRANTS = SUITE_CATALOG.apps.flatMap((a) => a.lines).find((l) => l.line === 'mtb3a.solo')!.grants;

function lineTable(table: LimitsTable, plan: keyof LimitsTable, packs: OrganizationLineFact['packs']): LimitsTable {
  const row = { ...table[plan] };
  if (plan === 'solo') {
    for (const [field, key] of Object.entries(PLAN_LIMIT_KEYS) as [keyof typeof PLAN_LIMIT_KEYS, string][]) {
      const more = LINE_GRANTS.find((g) => g.key === key)?.limits?.max;
      // `businesses` is the person's cap, and employees are open either way. An operator's higher number stays.
      if (more !== undefined && field !== 'businesses' && field !== 'employees') row[field] = Math.max(row[field], more);
    }
  }
  for (const [field, more] of Object.entries(packs ?? {})) row[field as PackedLimit] += more;
  return { ...table, [plan]: row };
}

/**
 * MUT-733 (ADR-293): with PAID_HARD_CAPS on and a Solo or Business payer, the gift's state from the payer's own row
 * (one read): the meter it lifts this month, and whether it can still be offered. Null otherwise (Starter's caps need no
 * rule; an owner-less firm, `org:`, is never capped, Q4).
 */
async function capRuleOf(store: PlanStore, subjectKey: string, plan: UsagePlan, now: Date): Promise<UsageStamp['caps'] | null> {
  if (!store.billing.paidHardCaps || !PAID_HARD_CAP_PLANS.has(plan)) return null;
  const payer = userIdOfSubject(subjectKey);
  if (!payer) return null;
  // MUT-752 (ADR-296 P6): a pilot tester is counted, never refused (plan: "no tester is blocked by a limit").
  if (await onPilot(store, payer, now)) return null;
  const gift = (await store.billing.overCapGiftOf(payer)) ?? NO_GIFT;
  const month = usageMonthOf(now);
  const giftMeter = gift.meter && giftCovers(gift, gift.meter, month) ? gift.meter : null; // never AI_READS (MUT-1013)
  return { paidHardCaps: true, giftMeter, giftAvailable: giftAvailable(gift, plan, true) };
}

/** MUT-752: the payer holds a live pilot grant (a cohort, not ACCOUNTANT). One read, only where a paid cap could refuse. */
async function onPilot(store: PlanStore, userId: string, now: Date): Promise<boolean> {
  return store.billing.hasLivePilot(userId, now);
}
