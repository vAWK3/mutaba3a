import type { OrganizationLineFact } from '../entitlement.js';
import { TIER_OF, type PlanName } from '../plans.js';
import { addDays, dayOf, startOfDay } from './contract/calendar.js';
import { planByLine } from './ledger.js';
import type { EngineStore } from './store.js';

/** MUT-2571: MTB3A's own gates read an organization's `mtb3a.*` line here, as one more source of a plan. */
export function organizationLines(store: Pick<EngineStore, 'orgs'>, now: () => Date) {
  return async (organizationIds: readonly string[]): Promise<OrganizationLineFact[]> =>
    [...(await store.orgs(organizationIds))].flatMap(([organizationId, org]) => {
      const on = planByLine(org, 'mtb3a', dayOf(now()));
      return on ? [{ organizationId, tier: TIER_OF[on.plan as PlanName] as OrganizationLineFact['tier'], until: on.lastDay ? startOfDay(addDays(on.lastDay, 1)) : null }] : [];
    });
}
