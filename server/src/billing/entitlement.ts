/**
 * MUT-358 (ADR-160, billing-spike.md §4): whether one hosted profile is entitled, and why.
 *
 * The person pays; the profile is what's entitled. Pure: the loader (coverage.ts) gathers the facts, this decides.
 * Rules run in order and the first that matches wins (mut-358-billing-core.md §2.2):
 *
 *   1 MALAFAT   CONNECTED Malafat integration          → ACTIVE (Malafat's add-on pays, MAL-870)
 *               MUT-2812, with MALAFAT_PAYS on: only while its Malafat grant runs (`isMalafatGrant`), else as any business
 *   2 OPERATOR  an unrevoked, unexpired grant           → ACTIVE
 *   3 STRIPE    a covering subscription, active/past_due → ACTIVE / GRACE (until its period end + 7 days, MUT-360)
 *     ORGANIZATION (MUT-2571, BILLING_ENGINE on) the profile's own mtb3a.* line, if no plan of the person's
 *               ranks as high                         → ACTIVE
 *   3b PILOT_GRACE (MUT-1102, ADR-388, PILOT_END on) the owner's own pilot grant ended by expiry within the grace
 *               (7 local days), no live grant, never paid   → ACTIVE, the grant's tier, until the grace ends
 *   4 TRIAL     trialStartedAt + 14 days > now          → ACTIVE
 *   5 STRIPE    a pause running now (MUT-532)           → READ_ONLY until it resumes, `paused`
 *     STRIPE    a covering subscription that lapsed, or  → READ_ONLY, for good (a payer is never LOCKED)
 *               one whose period + 7 days has passed
 *   6 TRIAL     ended, nobody ever paid                 → READ_ONLY until day 30, then LOCKED
 *   7 NONE      anything else (operator-issued, no trial) → READ_ONLY
 *
 * MUT-731 (ADR-284), with STARTER_PLAN on, rows 5–7 change (the option `starter`):
 *     STARTER   anything else, with an owner              → ACTIVE, tier STARTER (the free plan; never LOCKED)
 *     STRIPE    except: the latest lapse was a deliberate  → READ_ONLY, offering "Continue free on Starter"
 *               cancel after paying, with no Starter choice since
 *     NONE      no owner (an operator firm)               → READ_ONLY
 *
 * PILOT_GRACE is internal: the wire says OPERATOR (`wireSource`), so phones in the field that parse unknown sources as
 * null keep working; GET /v1/billing `pilotEnded.graceEndsAt` tells the grace apart.
 *
 * MUT-361 enforces it at the door (billing/gate.ts, ADR-181).
 * MUT-702 (ADR-275): tiers rank by plans.ts `RANK` (Firm > Business > Solo = legacy Freelancer); a trial is Business.
 */
import { inPilotGrace, pilotGraceEndsAtOf } from './pilot-end.js';
import { RANK, type ProfilePlanTier } from './plans.js';

/**
 * MUT-565 (ADR-251): ACCOUNTANT is a person's plan for client books. It lives in the same tables (one mirror, one grant
 * path). MUT-1724 (ADR-512 §13.2, amends ADR-251 d2): it also covers the person's own Business profiles
 * (`accountantCovers`); every other reading of "the person's plan" still leaves it out (`profilePlanSubscriptions`).
 */
export type BillingTier = Exclude<ProfilePlanTier, 'STARTER'>;
/** The tiers a profile can be entitled by: the stored ones, and (MUT-731) STARTER, which is never stored. */
export type ProfileBillingTier = ProfilePlanTier;
/** MUT-702 (ADR-275): what a running trial, and the trial's read-only and locked ends, resolve to. */
export const TRIAL_TIER: ProfileBillingTier = 'BUSINESS';
export type EntitlementState = 'ACTIVE' | 'GRACE' | 'READ_ONLY' | 'LOCKED';
export type EntitlementSource = 'MALAFAT' | 'OPERATOR' | 'STRIPE' | 'TRIAL' | 'STARTER' | 'NONE' | 'PILOT_GRACE' | 'ORGANIZATION';
/** The sources the API sends (EntitlementSourceSchema): PILOT_GRACE and ORGANIZATION are never sent. */
export type WireEntitlementSource = Exclude<EntitlementSource, 'PILOT_GRACE' | 'ORGANIZATION'>;

/**
 * MUT-1102 (plan T3): what `billing.source` says on the wire. The pilot grace is an operator grant's tier kept for a
 * week, and phones in the field parse an unknown source as null, so it goes out as OPERATOR. MUT-2571: a line of the
 * organization's own is paid for, so it goes out as STRIPE.
 */
export function wireSource(source: EntitlementSource): WireEntitlementSource {
  return source === 'PILOT_GRACE' ? 'OPERATOR' : source === 'ORGANIZATION' ? 'STRIPE' : source;
}

/** MUT-1102: an operator grant covers the profile, live or in its pilot grace (the readers that mean "a grant covers"). */
export function grantSource(source: EntitlementSource | undefined): boolean {
  return source === 'OPERATOR' || source === 'PILOT_GRACE';
}

export interface Entitlement {
  state: EntitlementState;
  source: EntitlementSource;
  tier: ProfileBillingTier | null;
  /** When this state ends, if it is known to: a grant's expiry, a period end, the trial's end or its lock date. */
  until: Date | null;
  /** MUT-532: READ_ONLY because the person paused their plan, until it restarts on `until`. Absent is false. */
  paused?: boolean;
  /**
   * MUT-731 (ADR-284): READ_ONLY because the owner is on Starter with more businesses than it allows and this one isn't
   * the one they keep active (billing/business-cap.ts). Absent is false.
   */
  planLimit?: boolean;
  /** MUT-2420 (ADR-785): READ_ONLY because the owner has not confirmed its billing details in time. Laid over at the door (billing-details/deadline.ts), never in the resolver. */
  detailsDue?: boolean;
  /**
   * MUT-2813: READ_ONLY because the organization's bill was not paid in time, or (MUT-2855) because it waits for the plan
   * it was made to buy. Paying ends this. Absent is false.
   */
  unpaid?: boolean;
  /** MUT-2855: with `unpaid`: nothing was bought for it yet, or what was has ended. `tier` is its owner's. Absent is false. */
  waits?: boolean;
  /** MUT-2858: open by a dated gift of its own (BAR-350) past its owner's count: once the gift ends it waits (`waits`). Absent is false. */
  waitsAfterGift?: boolean;
}

/**
 * D3, MUT-1721 (ADR-512, B8): the trial runs 30 days from `trialStartedAt` (it was 14), then Starter (or read-only, then
 * locked, with Starter off). The lock stays 16 days after the end, as it was (14 → 30), so the pre-Starter path keeps
 * its read-only window and the `ended` mail its stage.
 */
export const TRIAL_DAYS = 30;
export const TRIAL_LOCK_DAYS = TRIAL_DAYS + 16;
/**
 * MUT-360 review: a covering status counts only until its period ends plus this many days. A mirror that stopped
 * syncing (deleted customer, untagged product, revoked key) then ends in read-only, never in "paid for ever".
 */
export const PERIOD_GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface TrialTimeline {
  startedAt: Date;
  /** Day 30 (`TRIAL_DAYS`): the trial ends; the person's own profiles go to Starter, or read-only with Starter off. */
  endsAt: Date;
  /** `TRIAL_LOCK_DAYS`: with Starter off, a person who never paid is locked out, except Subscribe and Download my records. */
  lockAt: Date;
}

/**
 * MUT-361: the trial's dates from `User.trialStartedAt`. With `resolveEntitlement` (source TRIAL: ACTIVE, READ_ONLY,
 * LOCKED) this is what a trial reminder needs (MUT-419: day 11, the end, day 27). One rule, so the mails, Settings ›
 * Billing and the gate can't disagree about a date.
 */
export function trialTimelineOf(startedAt: Date): TrialTimeline {
  return { startedAt, endsAt: addDays(startedAt, TRIAL_DAYS), lockAt: addDays(startedAt, TRIAL_LOCK_DAYS) };
}

export interface ProfileFacts {
  organizationId: string;
  /** `profileOwnerOf(organization)`: null on an operator-provisioned firm. */
  ownerUserId: string | null;
  malafatConnected: boolean;
  /** MUT-1724: a Business profile (an owner, not a personal profile). Absent is false: the Accountant plan never reaches it. */
  business?: boolean;
}

export interface SubscriptionFact {
  /** The paying person (the subscription's BillingAccount.userId); null while the Stripe customer is unlinked. */
  userId: string | null;
  /** MUT-962: only an owner-less operator firm's tie is kept (compat); every other subscription is the payer's. */
  organizationId: string | null;
  tier: BillingTier;
  /** Stripe's own status string, kept as Stripe sends it. */
  status: string;
  currentPeriodEnd: Date;
  /** MUT-532: when a pause takes effect (Stripe keeps the status `active`); null or absent with none set. */
  pausedFrom?: Date | null;
  /** MUT-532: when it ends; null with a pause set means until someone resumes it. */
  pauseResumesAt?: Date | null;
  /** MUT-534: when Stripe ended it; null while it runs. MUT-731 orders lapses by it. */
  endedAt?: Date | null;
  /** MUT-731: Stripe's `trial_end`; null without a trial. */
  trialEnd?: Date | null;
  /** MUT-731: Stripe's `cancellation_details.reason`; null while it runs, or not mirrored yet (read as a deliberate cancel). */
  endedReason?: string | null;
  /** MUT-731: when the row was first mirrored, so a Starter choice made before this subscription doesn't apply to it. */
  createdAt?: Date;
}

export interface GrantFact {
  /** MUT-2571: how a moved grant (`OrganizationLineFact.movedFrom`) names it. Doubles may leave it out. */
  id?: string;
  /** Exactly one of userId (the person's own profiles) and organizationId (that profile) is set. */
  userId: string | null;
  organizationId: string | null;
  tier: BillingTier;
  expiresAt: Date | null;
  revokedAt: Date | null;
  /** MUT-752 (ADR-296): set = a pilot grant. Absent reads as null (MUT-1102's grace needs it; older doubles omit it). */
  cohort?: string | null;
  /** MUT-2812: `MALAFAT_GRANTED_BY` marks a firm's Malafat grant. */
  grantedBy?: string;
}

/** MUT-2571: the plan an organization has by its own line in Barmajiyat's billing (billing/engine). `until`: when it ends, if that is known. */
export interface OrganizationLineFact {
  organizationId: string;
  tier: Extract<BillingTier, 'SOLO' | 'BUSINESS' | 'FIRM'>;
  until: Date | null;
  /**
   * Set: not a line but the organization's own part of a person's grant, moved to it with an end of its own (port 0.8.0).
   * The value is that grant's id: it covers this organization no more, also after `until`.
   */
  movedFrom?: string;
  /** MUT-2634: what the organization's packs add to its plan's limits now. Absent: none. */
  packs?: Partial<Record<PackedLimit, number>>;
  /** MUT-2813: the bill it is on was not paid in time: it covers nothing, and the organization is read-only until it is paid. */
  unpaid?: true;
}
/** A plan limit a pack adds to (billing/plans.ts PlanLimits). */
export type PackedLimit = 'documentsPerMonth' | 'scansPerMonth' | 'aiReadsPerMonth' | 'aiReadsPerWeek' | 'members';

export interface BillingFacts {
  subscriptions: readonly SubscriptionFact[];
  grants: readonly GrantFact[];
  /** Owner id → trialStartedAt (null: never trialled). A missing owner counts as never trialled. */
  trialStarts: ReadonlyMap<string, Date | null>;
  /** MUT-731: owner id → when they chose "Continue free on Starter" (null: never). Absent: nobody chose. */
  starterChosen?: ReadonlyMap<string, Date | null>;
  /** MUT-2571: only while BILLING_ENGINE is on. */
  lines?: readonly OrganizationLineFact[];
}

/** MUT-731 (ADR-284): the server's STARTER_PLAN. Off resolves exactly as before Starter existed. */
export interface ResolveOptions {
  starter: boolean;
  /** MUT-1102 (ADR-388, plan T16): the server's PILOT_END. Off (or absent) resolves exactly as before the pilot grace. */
  pilotEnd?: boolean;
  /** MUT-2812: the server's MALAFAT_PAYS. Off (or absent): being connected to Malafat covers the profile, as before. */
  malafatPays?: boolean;
}

/**
 * MUT-2812: what a firm connected to Malafat had free on the day MTB3A became a paid add-on (scripts/malafat-grants.ts).
 * It keeps the MALAFAT answer itself, limits included, and only while the firm stays connected. It is never an operator's
 * plan grant: every reader of those leaves it out, so MTB3A can be bought while it runs.
 */
export const MALAFAT_GRANTED_BY = 'migration:mut2812';

export function isMalafatGrant(grant: Pick<GrantFact, 'grantedBy'>): boolean {
  return grant.grantedBy === MALAFAT_GRANTED_BY;
}

/** The organization's live Malafat grant, the one that lasts longest. */
export function malafatGrantOf<G extends GrantFact>(organizationId: string, grants: readonly G[], now: Date): G | undefined {
  return bestGrant(grants.filter((g) => isMalafatGrant(g) && g.organizationId === organizationId && grantIsLive(g, now)));
}

/** MUT-731: Stripe ends a trial cancelled at its end seconds after `trial_end`; within a day it never was paid for. */
export const TRIAL_END_TOLERANCE_DAYS = 1;
/** MUT-731: Stripe's reasons that are not the person's own decision (a failed or disputed payment). */
const NOT_CHOSEN_REASONS: ReadonlySet<string> = new Set(['payment_failed', 'payment_disputed']);

export const COVERING_STATUSES: ReadonlyMap<string, 'ACTIVE' | 'GRACE'> = new Map([
  ['active', 'ACTIVE'],
  ['trialing', 'ACTIVE'],
  ['past_due', 'GRACE'],
]);
/** A subscription that was paid for and then stopped. `incomplete_expired` is an abandoned checkout, never paid. */
const LAPSED_STATUSES: ReadonlySet<string> = new Set(['unpaid', 'canceled', 'paused']);
/** Statuses that never meant money changed hands: they neither cover nor count as having paid. */
export const NEVER_PAID_STATUSES: ReadonlySet<string> = new Set(['incomplete', 'incomplete_expired']);

/**
 * MUT-565 (ADR-251): the person's subscriptions as a profile plan sees them: without ACCOUNTANT ones. Every reader of
 * "the person's subscription" (Billing's shown plan, the yearly switch, pause and cancel, the offers, the Freelancer
 * Checkout's refusals, the come-back rule) goes through this, so the Accountant plan never stands in for it.
 */
export function profilePlanSubscriptions<T extends { tier?: BillingTier | null }>(subscriptions: readonly T[]): Array<T & { tier: Exclude<T['tier'], 'ACCOUNTANT'> }> {
  return subscriptions.filter((s): s is T & { tier: Exclude<T['tier'], 'ACCOUNTANT'> } => s.tier !== 'ACCOUNTANT');
}

/** MUT-565: the facts with every ACCOUNTANT subscription and grant left out (resolveEntitlement's first line). */
export function profileFacts<F extends BillingFacts>(facts: F): F {
  return { ...facts, subscriptions: profilePlanSubscriptions(facts.subscriptions), grants: facts.grants.filter((g) => g.tier !== 'ACCOUNTANT') };
}

type ProfileSubscriptionFact = SubscriptionFact & { tier: ProfileBillingTier };
type ProfileGrantFact = GrantFact & { tier: ProfileBillingTier };

export function resolveEntitlement(profile: ProfileFacts, allFacts: BillingFacts, now: Date, options: ResolveOptions = { starter: false }): Entitlement {
  // MUT-565: every row below the covering ones reads the profile plans only (no ACCOUNTANT fact).
  const filtered = profileFacts(withMovedGrants(allFacts, profile.organizationId));
  const facts = { ...filtered, subscriptions: filtered.subscriptions as readonly ProfileSubscriptionFact[], grants: filtered.grants as readonly ProfileGrantFact[] };
  if (profile.malafatConnected) {
    if (!options.malafatPays) return { state: 'ACTIVE', source: 'MALAFAT', tier: null, until: null };
    const kept = malafatGrantOf(profile.organizationId, allFacts.grants, now);
    if (kept) return { state: 'ACTIVE', source: 'MALAFAT', tier: null, until: kept.expiresAt };
  }

  // MUT-1724: a live ACCOUNTANT grant or covering subscription competes on rank for the subscriber's own businesses.
  const accountant = accountantCovers(profile) ? withMovedGrants(allFacts, profile.organizationId) : NO_FACTS;
  const grants = [...facts.grants, ...accountant.grants.filter((g) => g.tier === 'ACCOUNTANT')] as readonly ProfileGrantFact[];
  const grant = bestGrant(grants.filter((g) => grantCovers(g, profile) && grantIsLive(g, now)));
  // MUT-2571: paid for this organization alone, so it counts wherever nothing of the person's gives as much.
  const line = facts.lines?.find((l) => l.organizationId === profile.organizationId && l.movedFrom === undefined);
  const byLine = (over: ProfileBillingTier | undefined): Entitlement | null => (line && !line.unpaid && (over === undefined || RANK[line.tier] > RANK[over]) ? { state: 'ACTIVE', source: 'ORGANIZATION', tier: line.tier, until: line.until } : null);
  if (grant) return byLine(grant.tier) ?? { state: 'ACTIVE', source: 'OPERATOR', tier: grant.tier, until: grant.expiresAt };

  const subscriptions = facts.subscriptions.filter((s) => subscriptionCovers(s, profile));
  const withAccountant = [...subscriptions, ...(accountant.subscriptions.filter((s) => s.tier === 'ACCOUNTANT' && subscriptionCovers(s, profile)) as ProfileSubscriptionFact[])];
  const covering = bestSubscription(withAccountant.filter((s) => coveringState(s) !== undefined && !periodOver(s, now) && !pausedNow(s, now)));
  const own = byLine(covering?.tier);
  if (own) return own;
  if (covering) return { state: coveringState(covering)!, source: 'STRIPE', tier: covering.tier, until: covering.currentPeriodEnd };

  // MUT-1102 (ADR-388, plan T1): after a paid plan, before the trial and the lapse rows.
  const grace = options.pilotEnd === true ? pilotGraceGrant(profile, facts.grants, facts.subscriptions, now) : undefined;
  if (grace) return { state: 'ACTIVE', source: 'PILOT_GRACE', tier: grace.tier, until: pilotGraceEndsAtOf(grace.expiresAt) };

  const trialStartedAt = profile.ownerUserId ? (facts.trialStarts.get(profile.ownerUserId) ?? null) : null;
  const trialEnd = trialStartedAt && trialTimelineOf(trialStartedAt).endsAt;
  if (trialEnd && now < trialEnd) return { state: 'ACTIVE', source: 'TRIAL', tier: TRIAL_TIER, until: trialEnd };

  // MUT-2813: nothing else covers it, so it waits for its bill: never the free Starter plan, which would open it again.
  if (line?.unpaid) return { state: 'READ_ONLY', source: 'ORGANIZATION', tier: line.tier, until: null, unpaid: true };

  // MUT-532: before the lapse and the trial lock, so a pause is never LOCKED and says when it restarts.
  const paused = bestSubscription(subscriptions.filter((s) => pausedNow(s, now)));
  if (paused) return { state: 'READ_ONLY', source: 'STRIPE', tier: paused.tier, until: paused.pauseResumesAt ?? null, paused: true };

  const lapsedAll = subscriptions.filter((s) => LAPSED_STATUSES.has(s.status) || (coveringState(s) !== undefined && periodOver(s, now)));
  if (options.starter) return starterOrReadOnly(profile, lapsedAll, facts.starterChosen?.get(profile.ownerUserId ?? '') ?? null);

  const lapsed = bestSubscription(lapsedAll);
  if (lapsed) return { state: 'READ_ONLY', source: 'STRIPE', tier: lapsed.tier, until: null };

  const everPaid = subscriptions.some((s) => !NEVER_PAID_STATUSES.has(s.status));
  if (trialStartedAt && !everPaid) {
    const { lockAt } = trialTimelineOf(trialStartedAt);
    return now < lockAt
      ? { state: 'READ_ONLY', source: 'TRIAL', tier: TRIAL_TIER, until: lockAt }
      : { state: 'LOCKED', source: 'TRIAL', tier: TRIAL_TIER, until: null };
  }
  return { state: 'READ_ONLY', source: 'NONE', tier: null, until: null };
}

export const STARTER_ENTITLEMENT: Readonly<Entitlement> = { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null };

/**
 * MUT-731 (brief §2 rows 6–8): nothing covers the profile now. Starter, unless the most recent lapse (by when it ended,
 * not by rank) was a deliberate cancel of a plan that was paid for, and the person hasn't chosen Starter since that
 * subscription began: then read-only, as before, and the read-only screen offers Starter. No owner: no person to be on
 * Starter, read-only.
 */
function starterOrReadOnly(profile: ProfileFacts, lapsed: readonly ProfileSubscriptionFact[], starterChosenAt: Date | null): Entitlement {
  if (profile.ownerUserId === null) {
    const any = bestSubscription(lapsed);
    return { state: 'READ_ONLY', source: any ? 'STRIPE' : 'NONE', tier: any?.tier ?? null, until: null };
  }
  const latest = [...lapsed].sort((a, b) => endedTime(b) - endedTime(a))[0];
  if (latest && deliberateCancelAfterPaying(latest) && !(starterChosenAt && latest.createdAt && starterChosenAt >= latest.createdAt)) {
    return { state: 'READ_ONLY', source: 'STRIPE', tier: latest.tier, until: null };
  }
  return { ...STARTER_ENTITLEMENT };
}

function endedTime(s: SubscriptionFact): number {
  return (s.endedAt ?? s.currentPeriodEnd).getTime();
}

/**
 * A lapse the person chose, after money changed hands. Not: a failed or disputed payment (`unpaid`, or the reason says
 * so), Stripe's own `paused` (a trial that ended with no card), or a trial cancelled before it was paid (ended within a
 * day of `trial_end`). A reason not mirrored yet (null) counts as chosen: read-only, never a silent free plan.
 */
function deliberateCancelAfterPaying(s: SubscriptionFact): boolean {
  if (s.status === 'unpaid' || s.status === 'paused') return false;
  if (s.endedReason && NOT_CHOSEN_REASONS.has(s.endedReason)) return false;
  const trialEnd = s.trialEnd ?? null;
  if (trialEnd && s.endedAt && s.endedAt.getTime() <= addDays(trialEnd, TRIAL_END_TOLERANCE_DAYS).getTime()) return false;
  return true;
}

/**
 * MUT-1102 (ADR-388, plan T1, T7): the pilot grant whose grace covers the profile now, if any. Only the owner's own
 * pilot grants count (a person-grant with a cohort; ACCOUNTANT is already left out), so co-owned profiles follow their
 * creator (ADR-163). The grant whose end is the latest decides: it must have ended by expiry, never be revoked (a revoke
 * ends the pilot at once, also one made during the grace or a revoked extension after an expired grant) and be inside
 * its grace. No grace for an owner who has ever had
 * a subscription that took money (Stripe's own 7-day period grace never stacks with this one), and none while any grant
 * covering the profile is live (rule 2 already won then).
 */
function pilotGraceGrant(
  profile: ProfileFacts,
  grants: readonly ProfileGrantFact[],
  subscriptions: readonly ProfileSubscriptionFact[],
  now: Date,
): (ProfileGrantFact & { expiresAt: Date }) | undefined {
  const owner = profile.ownerUserId;
  if (owner === null) return undefined;
  if (subscriptions.some((s) => s.userId === owner && tookMoney(s))) return undefined;
  const pilots = grants.filter((g) => g.userId === owner && g.organizationId === null && (g.cohort ?? null) !== null);
  const latest = [...pilots].sort((a, b) => grantEndTime(b) - grantEndTime(a))[0];
  if (!latest || latest.expiresAt === null) return undefined;
  // AC: revoking ends the grace at once, also a revoke made during the grace.
  if (latest.revokedAt !== null && latest.revokedAt <= now) return undefined;
  if (!inPilotGrace(latest.expiresAt, now)) return undefined;
  return latest as ProfileGrantFact & { expiresAt: Date };
}

/** A grant's end: the revoke, else the expiry, whichever came first; never-ending grants sort last-ending. */
function grantEndTime(g: Pick<GrantFact, 'expiresAt' | 'revokedAt'>): number {
  const expires = g.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
  return g.revokedAt ? Math.min(g.revokedAt.getTime(), expires) : expires;
}

/**
 * MUT-1102: whether a subscription took money (or still may: a running one counts). Mirrors offer.ts `tookMoney`
 * (MUT-703 §13 Q6), kept here so this pure module imports nothing from checkout: one that never paid, or a trial
 * cancelled at or before its end, doesn't count.
 */
function tookMoney(s: SubscriptionFact): boolean {
  if (NEVER_PAID_STATUSES.has(s.status)) return false;
  const trialEnd = s.trialEnd ?? null;
  const endedAt = s.endedAt ?? null;
  return !(s.status === 'canceled' && trialEnd && endedAt && endedAt.getTime() <= trialEnd.getTime());
}

const NO_FACTS: Pick<BillingFacts, 'subscriptions' | 'grants'> = { subscriptions: [], grants: [] };

/**
 * MUT-1724 (ADR-512 §13.2): the Accountant plan reaches a Business profile its subscriber owns, never the personal
 * profile (`business` unset) nor an owner-less operator firm. Ownership is checked per fact by the usual cover rules.
 */
function accountantCovers(profile: ProfileFacts): boolean {
  return profile.business === true && profile.ownerUserId !== null;
}

/** MUT-2571: the grants as this organization has them: a moved one is its own, to its own end, and the person's is gone here. */
function withMovedGrants<F extends BillingFacts>(facts: F, organizationId: string): F {
  const moved = facts.lines?.filter((l) => l.organizationId === organizationId && l.movedFrom !== undefined) ?? [];
  if (!moved.length) return facts;
  const gone = new Set(moved.map((m) => m.movedFrom));
  const own = moved.map((m): GrantFact => ({ userId: null, organizationId, tier: m.tier, expiresAt: m.until, revokedAt: null }));
  return { ...facts, grants: [...facts.grants.filter((g) => g.id === undefined || !gone.has(g.id)), ...own] };
}

/**
 * MUT-2855: what the business has of its own (Malafat, a grant given or moved to it, its paid line), with everything its
 * owner has left out: a plan, a pilot, a trial or Starter. ACTIVE, or nothing covers it.
 */
export function resolveOnItsOwn(profile: ProfileFacts, facts: BillingFacts, now: Date, options: ResolveOptions): Entitlement {
  const grants = withMovedGrants(facts, profile.organizationId).grants.filter((g) => g.organizationId === profile.organizationId);
  const own: BillingFacts = { subscriptions: [], grants, trialStarts: new Map(), ...(facts.lines ? { lines: facts.lines } : {}) };
  return resolveEntitlement(profile, own, now, { ...options, starter: false });
}

/** MUT-2571: the live operator grants over a profile as they were given, before any was moved to it. */
export function liveGrantsOver<G extends GrantFact>(profile: ProfileFacts, grants: readonly G[], now: Date): G[] {
  return grants.filter((g) => (g.tier !== 'ACCOUNTANT' || accountantCovers(profile)) && grantCovers(g, profile) && grantIsLive(g, now));
}

function grantCovers(grant: GrantFact, profile: ProfileFacts): boolean {
  if (isMalafatGrant(grant)) return false;
  if (grant.organizationId !== null) return grant.organizationId === profile.organizationId;
  return grant.userId !== null && grant.userId === profile.ownerUserId;
}

export function grantIsLive(grant: Pick<GrantFact, 'revokedAt' | 'expiresAt'>, now: Date): boolean {
  return grant.revokedAt === null && (grant.expiresAt === null || grant.expiresAt > now);
}

/** The highest-ranked tier (plans.ts RANK), then the one that lasts longest (no expiry beats any expiry). */
function bestGrant<G extends GrantFact>(grants: readonly G[]): G | undefined {
  const lasts = (g: G) => g.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
  return [...grants].sort((a, b) => tierRank(b.tier) - tierRank(a.tier) || lasts(b) - lasts(a))[0];
}

/**
 * MUT-962 (ADR-512, amends ADR-160's binding): every tier, Firm included, covers the profiles its payer owns, and only
 * those. A stored organization tie never reaches a profile someone owns (MUT-360 D8/D9: it is typed by hand in Stripe).
 * Compat, to remove once every operator firm has an owner: an owner-less operator firm stays covered by the
 * subscription tied to it. Read time, so a later link needs no re-sync.
 */
function subscriptionCovers(subscription: SubscriptionFact, profile: ProfileFacts): boolean {
  if (profile.ownerUserId === null) return subscription.organizationId === profile.organizationId;
  return subscription.userId !== null && subscription.userId === profile.ownerUserId;
}

/** ACTIVE before GRACE, then the highest-ranked tier (plans.ts RANK), then the later period end. */
export function bestSubscription<S extends SubscriptionFact>(subscriptions: readonly S[]): S | undefined {
  const stateRank = (s: S) => (coveringState(s) === 'ACTIVE' ? 1 : 0);
  return [...subscriptions].sort(
    (a, b) => stateRank(b) - stateRank(a) || tierRank(b.tier) - tierRank(a.tier) || b.currentPeriodEnd.getTime() - a.currentPeriodEnd.getTime(),
  )[0];
}

/** Past the period end plus PERIOD_GRACE_DAYS: Stripe would have renewed or ended it by now, so the row is stale. */
export function periodOver(subscription: Pick<SubscriptionFact, 'currentPeriodEnd'>, now: Date): boolean {
  return addDays(subscription.currentPeriodEnd, PERIOD_GRACE_DAYS) <= now;
}

/** MUT-532: from `pausedFrom` (inclusive) to `pauseResumesAt` (exclusive), or for good with no end. */
export function pausedNow(subscription: Pick<SubscriptionFact, 'pausedFrom' | 'pauseResumesAt'>, now: Date): boolean {
  const from = subscription.pausedFrom ?? null;
  if (from === null || now < from) return false;
  const until = subscription.pauseResumesAt ?? null;
  return until === null || now < until;
}

export function coveringState(subscription: Pick<SubscriptionFact, 'status'>): 'ACTIVE' | 'GRACE' | undefined {
  return COVERING_STATUSES.get(subscription.status);
}

/** MUT-702: plans.ts RANK (MUT-1724: ACCOUNTANT ranks above Firm). */
function tierRank(tier: BillingTier): number {
  return RANK[tier];
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}
