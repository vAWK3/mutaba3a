import { createHash } from 'node:crypto';
import { profileOwnerOf } from '../../personal-profile.js';
import type { ProfileEntitlementRecord } from '../../platform/entitlements/resolve.js';
import type { BillingFactsRecord, LedgerStore, Organization } from '../../repositories/ports.js';
import { waitsForItsBill } from '../business-cap.js';
import { entitlementsWithFactsFor } from '../coverage.js';
import { liveGrantsOver, malafatGrantOf, NEVER_PAID_STATUSES, type Entitlement } from '../entitlement.js';
import { intervalOfLookupKey, type ProfilePlanTier } from '../plans.js';
import type { Catalog } from './contract/catalog.schema.js';
import { dayOf } from './contract/calendar.js';
import type { FactsReader, PersonFacts } from './service.js';

export type FactsStore = Pick<LedgerStore, 'billing' | 'planLimits' | 'organizations' | 'integrations' | 'entitlements' | 'barmajiyatIdentities'>;

/** The plan of the catalog that a tier has. Freelancer is no longer sold and moves to Solo (MUT-707); Accountant ranks with Firm. */
const PLAN: Record<Exclude<ProfilePlanTier, 'STARTER'>, string> = { SOLO: 'solo', FREELANCER: 'solo', BUSINESS: 'business', FIRM: 'firm', ACCOUNTANT: 'firm' };
/** The catalog's own way to say "no limit". */
const NO_LIMIT = 1_000_000;
const NOTHING: PersonFacts = { covered: [], granted: [] };

/**
 * What people's own plans and MTB3A's grants already give each organization, as MTB3A's gates read it, less the engine's own
 * lines. A paid plan covers the app: it is never charged again. While an operator's grant is on, no plan of the app is sold either
 * (port 0.8.0). A trial, and the week after a pilot, only turn things on, so a plan can be bought over them.
 */
export function personFacts(o: { store: FactsStore; catalog: Catalog; idsAfter: FactsReader['idsAfter'] }): FactsReader {
  const { store } = o;
  const billing: LedgerStore['billing'] = Object.create(store.billing, {
    factsFor: { value: async (input: Parameters<LedgerStore['billing']['factsFor']>[0]): Promise<BillingFactsRecord> => { const { lines, ...facts } = await store.billing.factsFor(input); return { ...facts, ...(lines ? { lines: lines.filter((l) => l.movedFrom !== undefined), linesLeftOut: new Set(lines.filter((l) => l.movedFrom === undefined).map((l) => l.organizationId)) } : {}) }; } },
  });
  /** Without what only a bought or given plan adds to another app (BAR-347). */
  const grantsOf = (plan: string) => (o.catalog.apps.flatMap((a) => a.lines).find((l) => l.line === `mtb3a.${plan}`)?.grants ?? []).filter((g) => !g.add);

  const paidOnce = (facts: Pick<BillingFactsRecord, 'subscriptions'>, userId: string) => facts.subscriptions.some((s) => s.userId === userId && !NEVER_PAID_STATUSES.has(s.status));

  const planOf = ({ state, tier }: Entitlement) => ((state === 'ACTIVE' || state === 'GRACE') && tier !== null && tier !== 'STARTER' ? PLAN[tier] : null);
  /** The subscription an answer comes from. */
  const subOf = (organization: Organization, e: Entitlement, facts: BillingFactsRecord) =>
    e.source === 'STRIPE' && planOf(e) !== null ? facts.subscriptions.find((s) => s.tier === e.tier && s.currentPeriodEnd.getTime() === e.until?.getTime() && (s.userId === profileOwnerOf(organization) || s.organizationId === organization.id)) : undefined;
  /** BAR-417: only a plan that was ended has a last day. One whose payment failed, or that will pause, goes on until it is gone. */
  const endOf = (e: Entitlement, sub: BillingFactsRecord['subscriptions'][number] | undefined) => (sub?.cancelAtPeriodEnd && e.until ? { endsOn: dayOf(new Date(e.until.getTime() - 1)) } : {});

  const factOf = (organization: Organization, entitlement: Entitlement, facts: BillingFactsRecord, rows: readonly ProfileEntitlementRecord[], uids: ReadonlyMap<string, string>, now: Date): PersonFacts => {
    const owner = profileOwnerOf(organization);
    const { source, state } = entitlement;
    const on = planOf(entitlement);
    const sub = subOf(organization, entitlement, facts);
    // MUT-2858: also while its own gift is on, when it will wait once that ends: its plan is sold to start the day after the gift.
    const onItsOwn = waitsForItsBill(entitlement) || entitlement.waitsAfterGift === true || (!!organization.billedSeparatelyAt && facts.linesLeftOut?.has(organization.id) === true);
    const live = rows.filter((r) => r.revokedAt === null && r.startsAt <= now && (r.endsAt === null || r.endsAt > now));
    return {
      covered: source === 'STRIPE' && on !== null ? [{
        app: 'mtb3a', plan: on,
        // Names the plan and not the person: the same for every organization it covers.
        planRef: `plan_${createHash('sha256').update(sub?.id ?? `${organization.id}`).digest('hex').slice(0, 24)}`,
        interval: intervalOfLookupKey(sub?.priceLookupKey ?? null) ?? 'month', currency: sub?.priceLookupKey?.endsWith('_usd') ? 'USD' : 'ILS',
        ...(entitlement.until ? { paidThrough: dayOf(new Date(entitlement.until.getTime() - 1)) } : {}),
        renews: sub !== undefined && !sub.cancelAtPeriodEnd && sub.pausedFrom === null && state === 'ACTIVE',
        ...endOf(entitlement, sub),
      }] : [],
      granted: [
        ...(on !== null && (source === 'PILOT_GRACE' || source === 'TRIAL') ? grantsOf(on).map((g) => ({ key: g.key, ...(g.limits ? { limits: g.limits } : {}) })) : []),
        // MUT-2812: a firm's Malafat grant turns MTB3A on in the bill's answer, which is what Malafat reads. It can be bought over.
        ...(source === 'MALAFAT' && malafatGrantOf(organization.id, facts.grants, now) ? grantsOf('firm').map((g) => ({ key: g.key, ...(g.limits ? { limits: g.limits } : {}) })) : []),
        ...live.map((r) => ({ key: r.key, ...(r.limits ? { limits: Object.fromEntries(Object.entries(r.limits).map(([k, v]) => [k, v ?? NO_LIMIT])) } : {}) })),
      ],
      // While Malafat covers the organization, no operator's grant is what turns MTB3A on.
      // MUT-2855: a business that waits for a plan of its own, or has bought it, has none of its owner's: that plan can be sold, runs on,
      // and no grant of theirs is moved to it. What was given to the business itself stays.
      given: source === 'MALAFAT' ? [] : grantsOver(organization, facts, now).filter((g) => g.userId === null || !onItsOwn).map((g) => {
        const uid = g.userId === null ? undefined : uids.get(g.userId);
        return {
          grantRef: g.id, app: 'mtb3a', plan: PLAN[g.tier], ...(g.expiresAt ? { until: dayOf(new Date(g.expiresAt.getTime() - 1)) } : {}),
          ...(uid !== undefined ? { uid } : {}), ...(g.userId !== null && paidOnce(facts, g.userId) ? { paid: true } : {}),
        };
      }),
      ...(owner !== null && facts.trialStarts.get(owner) ? { trialled: ['mtb3a'] } : {}),
    };
  };

  const grantsOver = (organization: Organization, facts: BillingFactsRecord, now: Date) =>
    liveGrantsOver({ organizationId: organization.id, ownerUserId: profileOwnerOf(organization), malafatConnected: false, business: organization.ownerUserId !== null && organization.personalOwnerUserId === null }, facts.grants, now);
  const uidsOf = async (organizations: readonly Organization[], facts: BillingFactsRecord, now: Date): Promise<Map<string, string>> => {
    const people = [...new Set(organizations.flatMap((x) => grantsOver(x, facts, now).flatMap((g) => g.userId ?? [])))];
    const links = await Promise.all(people.map((id) => store.barmajiyatIdentities.findByUser(id)));
    return new Map(links.flatMap((l) => (l ? [[l.userId, l.uid] as const] : [])));
  };

  return {
    idsAfter: o.idsAfter,
    async person(uid) {
      const link = await store.barmajiyatIdentities.findByUid(uid);
      if (!link) return null;
      const [organizations, facts] = await Promise.all([store.organizations.listOwnedBy(link.userId), store.billing.factsFor({ ownerUserIds: [link.userId], organizationIds: [] })]);
      return { orgIds: organizations.map((x) => x.id), refs: facts.grants.filter((g) => g.userId === link.userId).map((g) => g.id), paid: paidOnce(facts, link.userId) };
    },
    async of(orgIds, now) {
      if (!orgIds.length) return new Map();
      const organizations = await store.organizations.getByIds(orgIds);
      const [integrations, rows] = await Promise.all([
        store.integrations.listByOrganizationsAndProvider(organizations.map((x) => x.id), 'MALAFAT'),
        Promise.all(organizations.map((x) => store.entitlements.liveRows(x.id))),
      ]);
      const malafat = new Set(integrations.filter((i) => i.status === 'CONNECTED').map((i) => i.organizationId));
      const { entitlements, facts } = await entitlementsWithFactsFor({ billing, planLimits: store.planLimits }, organizations.map((organization) => ({ organization, malafatConnected: malafat.has(organization.id) })), now);
      const uids = await uidsOf(organizations, facts, now);
      // BAR-417: a grant or Malafat hides a plan the owner still pays for. Asked again without them, only for who has a subscription.
      const hidden = organizations.filter((x) => entitlements.get(x.id)!.source !== 'STRIPE' && facts.subscriptions.some((s) => s.userId === profileOwnerOf(x) || s.organizationId === x.id));
      const without: LedgerStore['billing'] = Object.create(store.billing, { factsFor: { value: async (): Promise<BillingFactsRecord> => ({ ...facts, grants: [] }) } });
      const paid = hidden.length ? (await entitlementsWithFactsFor({ billing: without, planLimits: store.planLimits }, hidden.map((organization) => ({ organization, malafatConnected: false })), now)).entitlements : new Map<string, Entitlement>();
      const behindOf = (x: Organization): Pick<PersonFacts, 'behind'> => {
        const e = paid.get(x.id), plan = e?.source === 'STRIPE' ? planOf(e) : null;
        return e && plan ? { behind: [{ app: 'mtb3a', plan, ...endOf(e, subOf(x, e, facts)) }] } : {};
      };
      const found = new Map(organizations.map((x, i) => [x.id, { ...factOf(x, entitlements.get(x.id)!, facts, rows[i]!, uids, now), ...behindOf(x) }]));
      // An organization that MTB3A doesn't know has no person plan here, and can still buy.
      return new Map(orgIds.map((id) => [id, found.get(id) ?? NOTHING]));
    },
  };
}
