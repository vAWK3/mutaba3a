import type { Mailer } from '../email/ports.js';
import type { Logger } from '../logger.js';
import { canCoOwn, ownsProfile } from '../personal-profile.js';
import type { BillingSubscriptionRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { addDays, PERIOD_GRACE_DAYS } from './entitlement.js';
import { jerusalemDayOf } from './offer-read.js';

/**
 * MUT-846 (ADR-512, Basel 2026-12-11: the creator's plan covers a shared profile, MUT-839 won't do): when the plan of
 * the person who created a co-owned profile is ending, every co-owner is told: a mail with the end day, and a banner
 * on the profile (`/v1/me` `coverageEnding`) until it is covered again. Three cases, one rule:
 *
 *   closing     the creator closed their account: the day their account (and what it covers) goes, or an earlier plan end
 *   cancelling  every live plan of the creator is set to end at its period end: that day
 *   lapsing     every live plan of the creator is past due: its period end plus the grace days
 *
 * A creator whose plan continues (another live plan that is not ending) tells nobody. Pure; the callers read the facts.
 */
export type CoverageEndingReason = 'closing' | 'cancelling' | 'lapsing';

export interface CoverageEnding {
  reason: CoverageEndingReason;
  endsOn: Date;
}

type PlanRow = Pick<BillingSubscriptionRecord, 'tier' | 'status' | 'currentPeriodEnd' | 'cancelAtPeriodEnd'>;

const LIVE_STATUSES: ReadonlySet<string> = new Set(['active', 'trialing', 'past_due']);

const earliest = (dates: readonly Date[]): Date => new Date(Math.min(...dates.map((d) => d.getTime())));
const latest = (dates: readonly Date[]): Date => new Date(Math.max(...dates.map((d) => d.getTime())));

/** The creator's coverage ending, or null while it continues (or while no paid plan of theirs covers anything). */
export function creatorCoverageEnding(input: { subscriptions: readonly PlanRow[]; closure: { deleteAfter: Date } | null; now: Date }): CoverageEnding | null {
  const { closure, now } = input;
  // The Accountant plan never covers a profile (ADR-251); a plan past its period and grace is not live.
  const live = input.subscriptions.filter((s) => s.tier !== 'ACCOUNTANT' && LIVE_STATUSES.has(s.status) && addDays(s.currentPeriodEnd, PERIOD_GRACE_DAYS) > now);
  const cancelling = live.filter((s) => s.cancelAtPeriodEnd);
  if (closure) {
    return { reason: 'closing', endsOn: earliest([closure.deleteAfter, ...cancelling.map((s) => s.currentPeriodEnd)]) };
  }
  if (live.length === 0) return null;
  if (cancelling.length === live.length) return { reason: 'cancelling', endsOn: latest(cancelling.map((s) => s.currentPeriodEnd)) };
  const pastDue = live.filter((s) => s.status === 'past_due');
  if (pastDue.length === live.length) return { reason: 'lapsing', endsOn: latest(pastDue.map((s) => addDays(s.currentPeriodEnd, PERIOD_GRACE_DAYS))) };
  return null;
}

type CoverageStore = Pick<LedgerStore, 'users' | 'billing'>;

/** What `/v1/me` shows a co-owner on a profile whose creator's plan is ending; null for the creator and for any other profile. */
export async function coverageEndingForProfile(store: CoverageStore, organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType'>, callerId: string, now: Date): Promise<CoverageEnding | null> {
  const creatorId = organization.ownerUserId;
  if (!creatorId || creatorId === callerId || !canCoOwn(organization)) return null;
  return coverageEndingOf(store, creatorId, now);
}

/** The creator's own state: their closure and plans, read now. */
export async function coverageEndingOf(store: CoverageStore, creatorId: string, now: Date, closureOverride?: { deleteAfter: Date } | null): Promise<CoverageEnding | null> {
  const [user, summary] = await Promise.all([store.users.getById(creatorId), store.billing.summaryOf(creatorId)]);
  return creatorCoverageEnding({ subscriptions: summary.subscriptions, closure: closureOverride === undefined ? (user?.closure ?? null) : closureOverride, now });
}

export interface WarnCoOwnersDeps {
  store: Pick<LedgerStore, 'users' | 'memberships' | 'organizations'>;
  mailer: Mailer | undefined;
  logger: Logger;
  /** Where the mail's button goes: the portal's sign-in. */
  signInLink: string;
}

const dayKey = (d: Date): string => {
  const day = jerusalemDayOf(d);
  return `${day.year}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
};

/**
 * Mails each co-owner of every shared profile `creatorId` created, once per profile, person and end day (the mailer's
 * send log keeps the key), in the co-owner's language. Best effort: a failure is logged, never the caller's. Returns
 * how many mails were handed to the mailer.
 */
export async function warnCoOwners(deps: WarnCoOwnersDeps, creatorId: string, ending: CoverageEnding): Promise<number> {
  const { store, mailer, logger } = deps;
  if (!mailer) return 0;
  let sent = 0;
  try {
    const memberships = await store.memberships.listByUser(creatorId);
    const profiles = (await Promise.all(memberships.map((m) => store.organizations.getById(m.organizationId)))).filter((o): o is Organization => o !== null && o.ownerUserId === creatorId && canCoOwn(o));
    for (const profile of profiles) {
      const owners = (await store.memberships.listByOrganization(profile.id)).filter((m) => m.userId !== creatorId && ownsProfile(profile, m.userId, m.role));
      for (const owner of owners) {
        const person = await store.users.getById(owner.userId);
        if (!person || person.status !== 'ACTIVE' || person.closure) continue;
        const result = await mailer.send({
          to: person.email,
          locale: person.locale,
          template: 'coowner-coverage-ending',
          vars: { profileName: profile.name, endsOn: jerusalemDayOf(ending.endsOn), signInLink: deps.signInLink },
          idempotencyKey: `coowner-coverage:${profile.id}:${person.id}:${dayKey(ending.endsOn)}`,
        });
        if (result.status === 'sent') sent++;
        else logger.debug({ template: 'coowner-coverage-ending', outcome: result.status }, 'co-owner coverage mail not sent');
      }
    }
  } catch (err) {
    logger.error({ err, creatorId, code: 'coowner_coverage_mail_failed' }, 'co-owner coverage mail not sent');
  }
  return sent;
}
