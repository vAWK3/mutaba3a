import { profileOwnerOf } from '../personal-profile.js';
import type { BillingFactsRecord, LedgerStore, MembershipRecord, Organization } from '../repositories/ports.js';
import { applyBusinessCap, enforcedBusinessCapOf, waitingForOwnPlan, type BusinessCapState } from './business-cap.js';
import { enforcedBusinessCapsOf } from './plans.js';
import { highWaterLimitsOf } from './plan-limits-store.js';
import { resolveOnItsOwn, resolveEntitlement, wireSource, type Entitlement, type ProfileFacts, type ResolveOptions } from './entitlement.js';
import { personStanding, type Standing } from './gate.js';

/**
 * What the coverage reads need: the billing facts, and (MUT-950) the plan-limit rows for the business lock. `planLimits`
 * is optional so a narrow store (a test double) still compiles; without it the lock uses the code values.
 */
export type CoverageStore = Pick<LedgerStore, 'billing'> & Partial<Pick<LedgerStore, 'planLimits'>>;

export interface ProfileForBilling {
  organization: Pick<Organization, 'id' | 'ownerUserId' | 'personalOwnerUserId' | 'billedSeparatelyAt'>;
  /** Already known to the caller (buildMe reads the Malafat integration for writerOfRecord). */
  malafatConnected: boolean;
}

/**
 * MUT-358 (brief §2.3): every profile's entitlement from one `billing.factsFor` call, however many profiles there are.
 * The facts are the owners' subscriptions, grants and trial starts, plus anything tied to the profiles themselves.
 */
export async function entitlementsFor(store: CoverageStore, profiles: readonly ProfileForBilling[], now: Date): Promise<Map<string, Entitlement>> {
  return (await entitlementsWithFactsFor(store, profiles, now)).entitlements;
}

/**
 * MUT-565 (ADR-251): the same single read, also handing back the facts, so /v1/me resolves the person's Accountant
 * plan from them with no query of its own. `personUserId` joins the owners asked about (always already there through
 * the personal profile; the set keeps it to one read either way).
 */
export async function entitlementsWithFactsFor(
  store: CoverageStore,
  profiles: readonly ProfileForBilling[],
  now: Date,
  personUserId?: string,
): Promise<{ entitlements: Map<string, Entitlement>; facts: BillingFactsRecord; businessCaps: Map<string, BusinessCapState> }> {
  const facts = await factsOf(store, profiles, personUserId);
  const options = resolveOptionsOf(store);
  const entitlements = new Map(profiles.map((profile) => [profile.organization.id, resolve(profile, facts, now, options)]));
  const paidCaps = store.billing.paidBusinessCaps === true;
  const businessCaps = options.starter || paidCaps ? await applyBusinessCounts(store, profiles, entitlements, facts, now, enforcedBusinessCapsOf(paidCaps)) : new Map<string, BusinessCapState>();
  return { entitlements, facts, businessCaps };
}

/** MUT-731 (ADR-284): the server's STARTER_PLAN, as the store was built with it. */
function starterOn(store: Pick<LedgerStore, 'billing'>): boolean {
  return store.billing.starterPlan === true;
}

/** MUT-731 STARTER_PLAN, MUT-1102 PILOT_END (ADR-388) and MUT-2812 MALAFAT_PAYS, as the store was built with them: every reader agrees. */
function resolveOptionsOf(store: Pick<LedgerStore, 'billing'>): ResolveOptions {
  return { starter: starterOn(store), pilotEnd: store.billing.pilotEnd === true, malafatPays: store.billing.malafatPays === true };
}

/** MUT-731 (brief §2 post-pass, eng review #6), MUT-2855: both counts, over every business of the owners concerned (one extra query, only for them). */
async function applyBusinessCounts(
  store: CoverageStore,
  profiles: readonly ProfileForBilling[],
  entitlements: Map<string, Entitlement>,
  facts: BillingFactsRecord,
  now: Date,
  enforced: ReadonlySet<string>,
): Promise<Map<string, BusinessCapState>> {
  const starters = new Set<string>();
  const waiters = new Set<string>();
  for (const { organization } of profiles) {
    if (organization.ownerUserId === null || organization.personalOwnerUserId !== null) continue;
    const entitlement = entitlements.get(organization.id);
    // BAR-76: a paid plan never turns a business read-only for its count (business-cap.ts cappedSource)...
    if (entitlement?.source === 'STARTER') starters.add(organization.ownerUserId);
    // ...except one made to be bought (MUT-2855), until it has a plan of its own.
    else if (entitlement && organization.billedSeparatelyAt && onPersonsPlan(entitlement)) waiters.add(organization.ownerUserId);
  }
  const owners = [...new Set([...starters, ...waiters])];
  if (owners.length === 0) return new Map();
  const [table, owned] = await Promise.all([highWaterLimitsOf(store, now), store.billing.ownedBusinessesOf(owners)]);
  const options = resolveOptionsOf(store);
  const missing = owned.filter((b) => !entitlements.has(b.organization.id));
  const all = new Map(entitlements);
  const more = missing.length > 0 ? await store.billing.factsFor({ ownerUserIds: owners, organizationIds: missing.map((b) => b.organization.id) }) : facts;
  for (const b of missing) all.set(b.organization.id, resolve({ organization: b.organization, malafatConnected: b.malafatConnected }, more, now, options));
  const connected = new Map(profiles.map((p) => [p.organization.id, p.malafatConnected]));
  for (const owner of waiters) {
    const counted = owned.filter((b) => b.ownerUserId === owner).flatMap(({ organization, malafatConnected }) => {
      const known = connected.get(organization.id);
      const read = known === undefined ? more : facts;
      const own = resolveOnItsOwn(factsProfile(organization, known ?? malafatConnected), read, now, options);
      // As POST /v1/profiles counts (owner-cap.ts uncountedBusinessesOf): only Malafat's and those with a line of their own, paid or not, are out.
      if (own.source === 'MALAFAT' || hasOwnLine(organization.id, read)) return [];
      return [{ organizationId: organization.id, billedSeparatelyAt: organization.billedSeparatelyAt ?? null, open: own.state === 'ACTIVE', organization, malafatConnected: known ?? malafatConnected, read }];
    });
    // MUT-2858: when an operator's gift to it (BAR-350) has a last day, beside which its plan can be bought ahead.
    const giftEnds = (id: string, read: BillingFactsRecord) => read.lines?.find((l) => l.organizationId === id && l.movedFrom?.startsWith('gift:') && l.until !== null && l.until > now)?.until ?? null;
    for (const { organizationId, billedSeparatelyAt, open, organization, malafatConnected, read } of counted) {
      const ends = billedSeparatelyAt && open ? giftEnds(organizationId, read) : null;
      if (ends) {
        // Would it wait once that gift is over? Its line stays, ended, so a grant moved to it doesn't come back. Only the mark is added.
        const ungifted = { ...read, lines: read.lines!.map((l) => (l.organizationId === organizationId && l.movedFrom?.startsWith('gift:') ? { ...l, until: now } : l)) };
        const profile = factsProfile(organization, malafatConnected);
        const after = resolveEntitlement(profile, ungifted, now, options);
        if (resolveOnItsOwn(profile, ungifted, now, options).state === 'ACTIVE' || !onPersonsPlan(after)) continue;
        const cap = enforcedBusinessCapOf({ tier: after.tier, state: 'ACTIVE' }, enforced, table);
        // By then a gift that ends no later is over too.
        const then = counted.map((b) => {
          const its = b.billedSeparatelyAt && b.open ? giftEnds(b.organizationId, b.read) : null;
          return its && its <= ends ? { ...b, open: false } : b;
        });
        if (cap !== null && waitingForOwnPlan(then, cap).includes(organizationId)) all.set(organizationId, { ...all.get(organizationId)!, waitsAfterGift: true });
        continue;
      }
      const entitlement = all.get(organizationId)!;
      if (!billedSeparatelyAt || open || !onPersonsPlan(entitlement)) continue;
      // A late payment keeps the plan's count, so it opens nothing.
      const cap = enforcedBusinessCapOf({ tier: entitlement.tier, state: 'ACTIVE' }, enforced, table);
      if (cap !== null && waitingForOwnPlan(counted, cap).includes(organizationId)) all.set(organizationId, { state: 'READ_ONLY', source: 'ORGANIZATION', tier: entitlement.tier, until: null, unpaid: true, waits: true });
    }
  }
  const states = starters.size > 0
    ? applyBusinessCap(all, owned.filter((b) => starters.has(b.ownerUserId)).map((b) => ({ organizationId: b.organization.id, ownerUserId: b.ownerUserId })), facts.activeBusinesses ?? new Map(), enforced, table)
    : new Map<string, BusinessCapState>();
  for (const id of entitlements.keys()) entitlements.set(id, all.get(id)!);
  return states;
}

/** MUT-2855: open by what its owner has (a plan, a pilot or the trial), or by something of its own that gives as much; Starter has its own count. */
function onPersonsPlan({ state, source, tier }: Entitlement): boolean {
  return (state === 'ACTIVE' || state === 'GRACE') && source !== 'STARTER' && source !== 'MALAFAT' && source !== 'ORGANIZATION' && tier !== null;
}

/** A profile the person belongs to, with what billing needs to resolve it. */
export interface MemberProfile extends ProfileForBilling {
  organization: Organization;
  membership: MembershipRecord;
}

/**
 * MUT-361 (review R7): every profile a person belongs to, in membership order, for `/v1/me` and the lapse gate's
 * standing. The organizations and their Malafat integrations are read in one tick each, not one membership at a time.
 */
export async function memberProfilesForBilling(store: Pick<LedgerStore, 'memberships' | 'organizations' | 'integrations'>, userId: string): Promise<MemberProfile[]> {
  const memberships = await store.memberships.listByUser(userId);
  const organizations = await Promise.all(memberships.map((m) => store.organizations.getById(m.organizationId)));
  const integrations = await Promise.all(organizations.map((o) => (o ? store.integrations.findByOrganizationAndProvider(o.id, 'MALAFAT') : null)));
  return memberships.flatMap((membership, i) => {
    const organization = organizations[i];
    return organization ? [{ organization, membership, malafatConnected: integrations[i]?.status === 'CONNECTED' }] : [];
  });
}

/**
 * MUT-861: `memberProfilesForBilling` for many people at once (a job's page of candidates): one read of the memberships,
 * one of the organizations, one of the Malafat integrations, however many people. Each person's profiles come back in
 * their membership order, as the single-person reader returns them.
 */
export async function memberProfilesForBillingMany(
  store: Pick<LedgerStore, 'memberships' | 'organizations' | 'integrations'>,
  userIds: readonly string[],
): Promise<Map<string, MemberProfile[]>> {
  const result = new Map<string, MemberProfile[]>(userIds.map((id) => [id, []]));
  if (userIds.length === 0) return result;
  const memberships = await store.memberships.listByUsers(userIds);
  const organizationIds = [...new Set(memberships.map((m) => m.organizationId))];
  if (organizationIds.length === 0) return result;
  const [organizations, integrations] = await Promise.all([
    store.organizations.getByIds(organizationIds),
    store.integrations.listByOrganizationsAndProvider(organizationIds, 'MALAFAT'),
  ]);
  const organizationById = new Map(organizations.map((o) => [o.id, o]));
  const connected = new Set(integrations.filter((i) => i.status === 'CONNECTED').map((i) => i.organizationId));
  for (const membership of memberships) {
    const organization = organizationById.get(membership.organizationId);
    if (organization) result.get(membership.userId)?.push({ organization, membership, malafatConnected: connected.has(organization.id) });
  }
  return result;
}

/** MUT-361: the person's standing (gate.ts `personStanding`) and each profile's entitlement, from one billing read. */
export async function standingOfPerson(
  store: Pick<LedgerStore, 'memberships' | 'organizations' | 'integrations' | 'billing'>,
  userId: string,
  now: Date,
): Promise<{ standing: Standing; entitlements: Map<string, Entitlement> }> {
  const profiles = await memberProfilesForBilling(store, userId);
  const entitlements = profiles.length > 0 ? await entitlementsFor(store, profiles, now) : new Map<string, Entitlement>();
  return { standing: personStanding([...entitlements.values()].map((e) => e.state)), entitlements };
}

/**
 * MUT-360 review (`billing:status`): the same single read, resolved twice per profile: as /v1/me reports it, and with
 * operator grants left out, so the operator can see Stripe covering before revoking a pilot grant.
 */
export async function billingStatusOf(store: Pick<LedgerStore, 'billing'>, profiles: readonly ProfileForBilling[], now: Date) {
  const { entitlements: current, facts } = await entitlementsWithFactsFor(store, profiles, now);
  const { lines, ...rest } = facts;
  const withoutGrants = { ...rest, grants: [], ...(lines ? { lines: lines.filter((l) => l.movedFrom === undefined) } : {}) };
  const options = resolveOptionsOf(store);
  return {
    subscriptions: facts.subscriptions,
    entitlements: new Map(profiles.map((profile) => [profile.organization.id, { current: current.get(profile.organization.id)!, withoutGrants: resolve(profile, withoutGrants, now, options) }])),
  };
}

async function factsOf(store: Pick<LedgerStore, 'billing'>, profiles: readonly ProfileForBilling[], personUserId?: string) {
  const owners = new Set<string>(personUserId ? [personUserId] : []);
  for (const { organization } of profiles) {
    const owner = profileOwnerOf(organization);
    if (owner) owners.add(owner);
  }
  return store.billing.factsFor({ ownerUserIds: [...owners], organizationIds: profiles.map((p) => p.organization.id) });
}

function resolve({ organization, malafatConnected }: ProfileForBilling, facts: BillingFactsRecord, now: Date, options: ResolveOptions = { starter: false }): Entitlement {
  const profile = factsProfile(organization, malafatConnected);
  // MUT-2855: one made to be bought has its own line once it is bought, metered and billed on its own: its owner's plan or pilot doesn't
  // count for it, above the count or under it, whether that line is paid or not.
  return organization.billedSeparatelyAt && hasOwnLine(organization.id, facts) ? resolveOnItsOwn(profile, facts, now, options) : resolveEntitlement(profile, facts, now, options);
}

function hasOwnLine(organizationId: string, facts: BillingFactsRecord): boolean {
  return facts.linesLeftOut?.has(organizationId) === true || (facts.lines ?? []).some((l) => l.organizationId === organizationId && l.movedFrom === undefined);
}

function factsProfile(organization: ProfileForBilling['organization'], malafatConnected: boolean): ProfileFacts {
  // MUT-1724: a Business profile is one with an owner that isn't a personal profile (the Accountant plan reaches only those).
  const business = organization.ownerUserId !== null && organization.personalOwnerUserId === null;
  return { organizationId: organization.id, ownerUserId: profileOwnerOf(organization), malafatConnected, business };
}

/** The wire shape on `/v1/me` (BillingEntitlementSchema): ISO timestamps. MUT-1102: the pilot grace goes out as OPERATOR. */
export function serializeEntitlement(entitlement: Entitlement) {
  return {
    state: entitlement.state,
    source: wireSource(entitlement.source),
    tier: entitlement.tier,
    until: entitlement.until?.toISOString() ?? null,
    paused: entitlement.paused === true,
    // MUT-731: read-only for the plan's business count (the person picks the active one); absent otherwise (additive).
    ...(entitlement.planLimit ? { planLimit: true } : {}),
    ...(entitlement.detailsDue ? { detailsDue: true } : {}),
    // MUT-2813: where it is settled, never why: a bookkeeper reads this too.
    ...(entitlement.unpaid ? { onBill: true } : {}),
  };
}
