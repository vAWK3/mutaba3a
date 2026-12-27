import type { OrganizationLineFact } from '../entitlement.js';
import { TIER_OF, type PlanName } from '../plans.js';
import { addDays, dayOf, startOfDay } from './contract/calendar.js';
import { planByLine } from './ledger.js';
import type { EngineStore } from './store.js';

/**
 * MUT-2571: MTB3A's own gates read an organization's `mtb3a.*` line here, as one more source of a plan, and the grants that
 * were moved to it, ended ones too: the person's grant doesn't come back over the organization.
 */
export function organizationLines(store: Pick<EngineStore, 'orgs'>, now: () => Date) {
  return async (organizationIds: readonly string[]): Promise<OrganizationLineFact[]> =>
    [...(await store.orgs(organizationIds))].flatMap(([organizationId, org]) => {
      const on = planByLine(org, 'mtb3a', dayOf(now()));
      const tierOf = (plan: string) => TIER_OF[plan as PlanName] as OrganizationLineFact['tier'];
      const after = (last: string) => startOfDay(addDays(last, 1));
      return [
        ...(on ? [{ organizationId, tier: tierOf(on.plan), until: on.lastDay ? after(on.lastDay) : null }] : []),
        ...org.planGrants.filter((g) => g.app === 'mtb3a').map((g) => ({ organizationId, tier: tierOf(g.plan), until: after(g.until), movedFrom: g.grantRef })),
      ];
    });
}
