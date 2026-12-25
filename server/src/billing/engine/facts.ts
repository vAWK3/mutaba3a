import { createHash } from 'node:crypto';
import { profileOwnerOf } from '../../personal-profile.js';
import type { ProfileEntitlementRecord } from '../../platform/entitlements/resolve.js';
import type { BillingFactsRecord, LedgerStore, Organization } from '../../repositories/ports.js';
import { entitlementsWithFactsFor } from '../coverage.js';
import { grantSource, type Entitlement } from '../entitlement.js';
import { intervalOfLookupKey, type ProfilePlanTier } from '../plans.js';
import type { Catalog } from './contract/catalog.schema.js';
import { dayOf } from './contract/calendar.js';
import type { FactsReader, PersonFacts } from './service.js';

export type FactsStore = Pick<LedgerStore, 'billing' | 'planLimits' | 'organizations' | 'integrations' | 'entitlements'>;

/** The plan of the catalog that a tier has. Freelancer is no longer sold and moves to Solo (MUT-707); Accountant ranks with Firm. */
const PLAN: Record<Exclude<ProfilePlanTier, 'STARTER'>, string> = { SOLO: 'solo', FREELANCER: 'solo', BUSINESS: 'business', FIRM: 'firm', ACCOUNTANT: 'firm' };
/** The catalog's own way to say "no limit". */
const NO_LIMIT = 1_000_000;
const NOTHING: PersonFacts = { covered: [], granted: [] };

/**
 * What people's own plans and MTB3A's grants already give each organization, as MTB3A's gates read it, less the engine's own
 * lines. A paid plan covers the app: it is never charged again. A grant or a trial only turns things on, so a plan can be bought over it.
 */
export function personFacts(o: { store: FactsStore; catalog: Catalog; idsAfter: FactsReader['idsAfter'] }): FactsReader {
  const { store } = o;
  const billing: LedgerStore['billing'] = Object.create(store.billing, {
    factsFor: { value: async (input: Parameters<LedgerStore['billing']['factsFor']>[0]): Promise<BillingFactsRecord> => { const { lines: _, ...facts } = await store.billing.factsFor(input); return facts; } },
  });
  const grantsOf = (plan: string) => o.catalog.apps.flatMap((a) => a.lines).find((l) => l.line === `mtb3a.${plan}`)?.grants ?? [];

  const factOf = (organization: Organization, entitlement: Entitlement, facts: BillingFactsRecord, rows: readonly ProfileEntitlementRecord[], now: Date): PersonFacts => {
    const owner = profileOwnerOf(organization);
    const { source, state, tier } = entitlement;
    const on = (state === 'ACTIVE' || state === 'GRACE') && tier !== null && tier !== 'STARTER' ? PLAN[tier] : null;
    const sub = source === 'STRIPE' && on !== null ? facts.subscriptions.find((s) => s.tier === tier && s.currentPeriodEnd.getTime() === entitlement.until?.getTime() && (s.userId === owner || s.organizationId === organization.id)) : undefined;
    const live = rows.filter((r) => r.revokedAt === null && r.startsAt <= now && (r.endsAt === null || r.endsAt > now));
    return {
      covered: source === 'STRIPE' && on !== null ? [{
        app: 'mtb3a', plan: on,
        // Names the plan and not the person: the same for every organization it covers.
        planRef: `plan_${createHash('sha256').update(sub?.id ?? `${organization.id}`).digest('hex').slice(0, 24)}`,
        interval: intervalOfLookupKey(sub?.priceLookupKey ?? null) ?? 'month', currency: sub?.priceLookupKey?.endsWith('_usd') ? 'USD' : 'ILS',
        ...(entitlement.until ? { paidThrough: dayOf(new Date(entitlement.until.getTime() - 1)) } : {}),
        renews: sub !== undefined && !sub.cancelAtPeriodEnd && sub.pausedFrom === null && state === 'ACTIVE',
      }] : [],
      granted: [
        ...(on !== null && (grantSource(source) || source === 'TRIAL') ? grantsOf(on).map((g) => ({ key: g.key, ...(g.limits ? { limits: g.limits } : {}) })) : []),
        ...live.map((r) => ({ key: r.key, ...(r.limits ? { limits: Object.fromEntries(Object.entries(r.limits).map(([k, v]) => [k, v ?? NO_LIMIT])) } : {}) })),
      ],
      ...(owner !== null && facts.trialStarts.get(owner) ? { trialled: ['mtb3a'] } : {}),
    };
  };

  return {
    idsAfter: o.idsAfter,
    async of(orgIds, now) {
      if (!orgIds.length) return new Map();
      const organizations = await store.organizations.getByIds(orgIds);
      const [integrations, rows] = await Promise.all([
        store.integrations.listByOrganizationsAndProvider(organizations.map((x) => x.id), 'MALAFAT'),
        Promise.all(organizations.map((x) => store.entitlements.liveRows(x.id))),
      ]);
      const malafat = new Set(integrations.filter((i) => i.status === 'CONNECTED').map((i) => i.organizationId));
      const { entitlements, facts } = await entitlementsWithFactsFor({ billing, planLimits: store.planLimits }, organizations.map((organization) => ({ organization, malafatConnected: malafat.has(organization.id) })), now);
      const found = new Map(organizations.map((x, i) => [x.id, factOf(x, entitlements.get(x.id)!, facts, rows[i]!, now)]));
      // An organization that MTB3A doesn't know has no person plan here, and can still buy.
      return new Map(orgIds.map((id) => [id, found.get(id) ?? NOTHING]));
    },
  };
}
