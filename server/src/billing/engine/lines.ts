import type { OrganizationLineFact, PackedLimit } from '../entitlement.js';
import { TIER_OF, type PlanName } from '../plans.js';
import { isReviewers } from '../../reviewers.js';
import { addDays, dayOf, startOfDay } from './contract/calendar.js';
import { SUITE_CATALOG } from './catalog.js';
import { alive, aloneOff, planByLine, unpaidPlan, type OrgState } from './ledger.js';
import type { EngineStore } from './store.js';

/** The catalog's grant for a pack, and the plan limit it adds to. A seat is one more partner or staff member. */
const LIMIT_OF: Readonly<Record<string, PackedLimit>> = {
  'mtb3a.documents_per_month': 'documentsPerMonth',
  'mtb3a.scans_per_month': 'scansPerMonth',
  'mtb3a.ai_reads_per_month': 'aiReadsPerMonth',
  'mtb3a.ai_reads_per_week': 'aiReadsPerWeek',
  'mtb3a.extra_seats': 'members',
};

/** MUT-2634: what the packs that are on today add, each as many times as it was bought. Sizes are the catalog's. */
export function packsOf(org: OrgState, today: string): Partial<Record<PackedLimit, number>> {
  const added: Partial<Record<PackedLimit, number>> = {};
  for (const l of org.lines) {
    const c = SUITE_CATALOG.apps.flatMap((a) => a.lines).find((x) => x.line === l.line);
    if (!c?.pack || !l.line.startsWith('mtb3a.') || !alive(l, today) || aloneOff(org, l.line, today)) continue;
    for (const g of c.grants) {
      const field = LIMIT_OF[g.key];
      if (field) added[field] = (added[field] ?? 0) + (g.limits?.max ?? 0) * (l.lower && l.lower.from <= today ? l.lower.quantity : l.quantity ?? 1);
    }
  }
  return added;
}

const withPacks = (packs: Partial<Record<PackedLimit, number>>) => (Object.keys(packs).length ? { packs } : {});

const withoutUnpaid = ({ pastDue: _pastDue, bills: _bills, linesOn: _on, unpaidPlans: _plans, ...org }: OrgState): OrgState => org;

/**
 * MUT-2571: MTB3A's own gates read an organization's `mtb3a.*` line here, as one more source of a plan, the plan an
 * operator gave it (BAR-350), and the grants that were moved to it, ended ones too: the person's grant doesn't come back over the organization.
 */
export function organizationLines(store: Pick<EngineStore, 'orgs'>, now: () => Date) {
  return async (organizationIds: readonly string[]): Promise<OrganizationLineFact[]> =>
    [...(await store.orgs(organizationIds))].flatMap(([organizationId, stored]) => {
      // MUT-2860: never off for a bill, also before the engine's next run takes an old one away.
      const org = isReviewers(organizationId) ? withoutUnpaid(stored) : stored;
      const today = dayOf(now());
      const on = planByLine(org, 'mtb3a', today);
      const unpaid = unpaidPlan(org, 'mtb3a', today);
      const tierOf = (plan: string) => TIER_OF[plan as PlanName] as OrganizationLineFact['tier'];
      const after = (last: string) => startOfDay(addDays(last, 1));
      return [
        ...(on ? [{ organizationId, tier: tierOf(on.plan), until: on.lastDay ? after(on.lastDay) : null, ...withPacks(packsOf(org, today)) }] : []),
        ...(unpaid ? [{ organizationId, tier: tierOf(unpaid), until: null, unpaid: true as const, ...withPacks(packsOf(org, today)) }] : []),
        ...org.planGrants.filter((g) => g.app === 'mtb3a').map((g) => ({ organizationId, tier: tierOf(g.plan), until: g.until ? after(g.until) : null, movedFrom: g.grantRef })),
      ];
    });
}
