import { describe, expect, it } from 'vitest';
import type { Entitlement, EntitlementSource, EntitlementState } from '../../../billing/entitlement.js';
import { limitsAt } from '../../../billing/plan-limits.js';
import { PLAN_FEATURES, planOfTier, type ProfilePlanTier } from '../../../billing/plans.js';
import { taxAuthorityPlanFor } from '../../../issuing/tax-authority-plan.js';
import { booksCheckAccessFor } from '../../../books-check/access.js';
import { INTEGRATION_PROVIDERS, PARTNER_APPS, partnerMayHold } from '../../partner-apps.js';
import type { UsagePlan } from '../../../usage/kinds.js';
import { CATALOG, CATALOG_KEYS, catalogItem, GRANT_KEYS, PLAN_LIMIT_KEYS, visibleTo } from '../catalog.js';
import { digestOf, resolveEntitlements, type EntitlementFacts, type ProfileEntitlementRecord } from '../resolve.js';

/** MUT-1751 (ADR-519): the catalog, and what the pure resolver makes of today's facts and the stored rows. */
const NOW = new Date('2026-12-23T10:00:00Z');
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000);
const LIMITS = limitsAt([], NOW);
const NO_GRANTS: EntitlementFacts['grants'] = { invoicing: null, team_access: null, accountant_access: null, email_receipts: null, invoice_inbox: null, agent_access: null };
const facts = (over: Partial<EntitlementFacts> & { entitlement?: Entitlement } = {}): EntitlementFacts => ({ entitlement: { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null }, plan: 'starter', paidPlan: 'starter', limits: LIMITS, limitsChangeAt: null, grants: NO_GRANTS, taxAuthority: false, ...over });
const row = (over: Partial<ProfileEntitlementRecord> = {}): ProfileEntitlementRecord => ({ id: 'r', organizationId: 'o', key: 'hr.work_hours', limits: null, source: 'PARTNER', sourceProvider: 'MALAFAT', sourceRef: 'addon-1', startsAt: day(-1), endsAt: null, revokedAt: null, grantedBy: 'x', createdAt: day(-1), ...over });
const itemOf = (f: EntitlementFacts, key: string, rows: ProfileEntitlementRecord[] = []) => resolveEntitlements(f, rows, NOW).items.find((i) => i.key === key)!;

describe('the catalog', () => {
  it('namespaces every key by its app, and names who sells it', () => {
    for (const key of CATALOG_KEYS) {
      const item = CATALOG[key]!;
      const namespace = item.app === 'MTB3A' ? 'mtb3a' : PARTNER_APPS[item.app].catalogNamespace;
      expect(key).toMatch(new RegExp(`^${namespace}\\.[a-z0-9_]+$`));
      // MTB3A's own are derived from its plans; an app's are sold by someone, or only on the Barmajiyat bill (BAR-347): then nobody sees them here.
      if (item.app === 'MTB3A') expect(item.sellers).toEqual([]);
      else if (item.sellers.length === 0) for (const app of [null, ...INTEGRATION_PROVIDERS]) expect(visibleTo(app, key)).toBe(false);
      // MUT-1782: an app that sells something may say so, with its key and its service token.
      for (const seller of item.sellers) if (seller !== 'MTB3A') for (const kind of ['apiKey', 'service'] as const) expect(partnerMayHold(seller, kind, 'entitlements:grant')).toBe(true);
    }
    expect(catalogItem('hr.work_hours')?.sellers).toEqual(['MTB3A', 'MALAFAT', 'MTHOOL']);
    for (const p of INTEGRATION_PROVIDERS) expect(CATALOG_KEYS.some((k) => k.startsWith(`${PARTNER_APPS[p].catalogNamespace}.`))).toBe(true);
  });

  it('knows nothing by an inherited name', () => {
    for (const key of ['toString', 'constructor', '__proto__', 'hr.nothing']) expect(catalogItem(key)).toBeNull();
  });
});

describe('derived items say what today’s own gates say (golden)', () => {
  const tiers: ProfilePlanTier[] = ['STARTER', 'SOLO', 'BUSINESS', 'FIRM', 'FREELANCER', 'ACCOUNTANT'];
  const covers: Array<[EntitlementState, EntitlementSource]> = [['ACTIVE', 'STRIPE'], ['GRACE', 'STRIPE'], ['ACTIVE', 'OPERATOR'], ['ACTIVE', 'TRIAL'], ['ACTIVE', 'PILOT_GRACE'], ['READ_ONLY', 'STRIPE'], ['LOCKED', 'TRIAL']];
  const cases: Array<{ name: string; entitlement: Entitlement; plan: UsagePlan }> = [
    ...tiers.flatMap((tier) => covers.map(([state, source]) => ({ name: `${tier} ${state} ${source}`, entitlement: { state, source, tier, until: null }, plan: (state === 'ACTIVE' || state === 'GRACE' ? planOfTier(tier) : 'none') as UsagePlan }))),
    { name: 'Malafat', entitlement: { state: 'ACTIVE', source: 'MALAFAT', tier: null, until: null }, plan: 'malafat' },
    { name: 'nothing', entitlement: { state: 'READ_ONLY', source: 'NONE', tier: null, until: null }, plan: 'none' },
  ];

  it.each(cases)('$name', ({ entitlement, plan }) => {
    const covered = entitlement.state === 'ACTIVE' || entitlement.state === 'GRACE';
    const paidPlan: UsagePlan = entitlement.source === 'TRIAL' ? 'none' : plan;
    const f = facts({ entitlement, plan, paidPlan, taxAuthority: taxAuthorityPlanFor(plan).allowed, grants: { ...NO_GRANTS, invoicing: 'EVERYONE', agent_access: 'OPERATOR' } });
    expect(itemOf(f, 'mtb3a.tax_authority').on).toBe(covered && taxAuthorityPlanFor(plan).allowed);
    expect(itemOf(f, 'mtb3a.books_check').on).toBe(covered && booksCheckAccessFor(paidPlan, null) === 'full');
    expect(itemOf(f, 'mtb3a.payroll').on).toBe(covered && (plan === 'malafat' || (plan !== 'none' && PLAN_FEATURES[plan].payroll)));
    for (const [field, key] of Object.entries(PLAN_LIMIT_KEYS) as Array<[keyof typeof PLAN_LIMIT_KEYS, string]>) {
      const item = itemOf(f, key);
      if (!covered) expect(item).toMatchObject({ on: false, limits: {} });
      else if (plan === 'malafat' || plan === 'freelancer') expect(item).toMatchObject({ on: true, limits: { max: null } });
      else {
        const max = LIMITS[plan as Exclude<UsagePlan, 'malafat' | 'freelancer' | 'none'>][field];
        expect(item).toMatchObject(max > 0 ? { on: true, limits: { max } } : { on: false, limits: {} });
      }
    }
    expect(itemOf(f, GRANT_KEYS.invoicing)).toMatchObject({ on: covered });
    expect(itemOf(f, GRANT_KEYS.team_access).on).toBe(false);
    // Nothing of another app's comes with a plan.
    for (const key of ['hr.work_hours', 'pos.issuing', 'legal.case_management']) expect(itemOf(f, key).on).toBe(false);
  });

  it('names what covers it on the wire: the pilot’s grace as an operator grant', () => {
    expect(itemOf(facts({ entitlement: { state: 'ACTIVE', source: 'PILOT_GRACE', tier: 'BUSINESS', until: day(3) }, plan: 'business', paidPlan: 'business', taxAuthority: true }), 'mtb3a.tax_authority').sources).toEqual([{ source: 'OPERATOR', until: day(3).toISOString() }]);
  });
});

describe('stored rows', () => {
  it('turn an app’s item on, and say who did', () => {
    expect(itemOf(facts(), 'hr.work_hours', [row({ limits: { employees: 25 }, endsAt: day(30) })])).toEqual({ key: 'hr.work_hours', on: true, limits: { employees: 25 }, sources: [{ source: 'PARTNER', provider: 'MALAFAT', until: day(30).toISOString() }] });
  });

  it('count only while they stand: not revoked, not before they start, not once they end', () => {
    for (const over of [{ revokedAt: day(-0.5) }, { startsAt: day(1) }, { endsAt: NOW }]) expect(itemOf(facts(), 'hr.work_hours', [row(over)]).on).toBe(false);
  });

  it('keep each other’s item on, with the most generous limit; none given is no limit', () => {
    const two = [row({ limits: { employees: 5 } }), row({ id: 'r2', source: 'OPERATOR', sourceProvider: null, limits: { employees: 40 } })];
    expect(itemOf(facts(), 'hr.work_hours', two)).toMatchObject({ on: true, limits: { employees: 40 } });
    expect(itemOf(facts(), 'hr.work_hours', [two[0]!, { ...two[1]!, revokedAt: day(-0.1) }])).toMatchObject({ on: true, limits: { employees: 5 } });
    expect(itemOf(facts(), 'hr.work_hours', [two[0]!, { ...two[1]!, limits: null }])).toMatchObject({ limits: { employees: null } });
  });

  it('never add an item the catalog does not have', () => {
    expect(resolveEntitlements(facts(), [row({ key: 'hr.everything' })], NOW).items.map((i) => i.key)).toEqual([...CATALOG_KEYS]);
  });
});

describe('when it changes', () => {
  it('names the next moment an answer changes by itself', () => {
    const next = (f: EntitlementFacts, rows: ProfileEntitlementRecord[]) => resolveEntitlements(f, rows, NOW).nextChangeAt;
    expect(next(facts(), [])).toBeNull();
    expect(next(facts({ entitlement: { state: 'ACTIVE', source: 'TRIAL', tier: 'BUSINESS', until: day(9) } }), [row({ endsAt: day(20) }), row({ startsAt: day(4) }), row({ endsAt: day(2), revokedAt: NOW })])).toEqual(day(4));
    expect(next(facts({ limitsChangeAt: day(3) }), [])).toEqual(day(3));
  });

  it('has one digest per answer', () => {
    const digest = (rows: ProfileEntitlementRecord[]) => digestOf(resolveEntitlements(facts(), rows, NOW).items);
    expect(digest([])).toBe(digest([row({ revokedAt: NOW })]));
    expect(digest([row()])).not.toBe(digest([]));
    expect(digest([row({ limits: { employees: 1 } })])).not.toBe(digest([row({ limits: { employees: 2 } })]));
  });
});
