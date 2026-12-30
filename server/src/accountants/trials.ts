/**
 * MUT-1352 (epic MUT-1351, ADR-469, plan T3/T4/T7/T8): the trial an approved accountant gives a customer, as the desk
 * routes need it. The day and cap rules are billing/accountant-trial.ts; this module turns them into grants and views.
 *
 *   set-up  ── newTrialOf ──► ProvisionCustomerInput.trialGrant (written with the account) + the 201's `trial`
 *   desk    ── deskTrialsOf(grantsOfUsers) ──► each row's `trial` (one read per page)
 *   change  ── changedTrialOf ──► billing.replaceGrant (revoke + new grant, one write)
 */
import { randomUUID } from 'node:crypto';
import {
  trialCapOf,
  trialExpiresAtOf,
  trialLastDayOf,
  trialPhaseOf,
  trialStartDayOf,
  validateTrial,
  type TrialPhase,
  type TrialPlan,
} from '../billing/accountant-trial.js';
import { pilotLastDayOf } from '../billing/pilot-end.js';
import { daysBetween, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { AuditEventInput, CreateGrantInput, EntitlementGrantRecord } from '../repositories/ports.js';

/** ACCOUNTANT_TRIALS on: the pilot window's end (00:00 Asia/Jerusalem) and the cohort a pilot trial carries. */
export interface AccountantTrialConfig {
  pilotEndsAt: Date;
  cohort: string;
  /** MUT-2630 (Basel: no trial): nothing is given or lengthened; running trials are still read and end as they would. */
  givingOff?: boolean;
}

export interface TrialView {
  phase: TrialPhase;
  tier: TrialPlan;
  startDay: IsoDate;
  lastDay: IsoDate;
  endsAt: string;
  days: number;
}

export interface DeskTrialView extends TrialView {
  maxDays: number;
  changeable: boolean;
}

export const TRIAL_AUDIT_GIVEN = 'accountant.trial_given';
export const TRIAL_AUDIT_CHANGED = 'accountant.trial_changed';

const reasonOf = (days: number) => `accountant trial ${days}d`;

/** What a set-up may give now. A brand-new account is never lifted, so its cap is 60 in the pilot. */
export function trialPolicyOf(config: AccountantTrialConfig | null, now: Date): { phase: TrialPhase; maxDays: number } | null {
  if (config?.givingOff) return null;
  if (!config) return null;
  const phase = trialPhaseOf(now, config.pilotEndsAt);
  return { phase, maxDays: trialCapOf(phase, false) };
}

/** A pilot trial carries the cohort; an after-pilot one doesn't. */
const phaseOfGrant = (grant: Pick<EntitlementGrantRecord, 'cohort'>): TrialPhase => (grant.cohort !== null ? 'pilot' : 'after');

function refuse(reason: string, max?: number): never {
  throw new ApiError('VALIDATION_FAILED', 'The trial is not allowed', { reason, ...(max !== undefined ? { max } : {}) });
}

function grantFieldsOf(config: AccountantTrialConfig, phase: TrialPhase, accountantUserId: string) {
  return phase === 'pilot' ? { cohort: config.cohort, referredByUserId: accountantUserId } : { cohort: null, referredByUserId: null };
}

export function viewOf(grant: Pick<EntitlementGrantRecord, 'cohort' | 'tier' | 'expiresAt'>, startDay: IsoDate): TrialView {
  const endsAt = grant.expiresAt!;
  const lastDay = pilotLastDayOf(endsAt);
  return { phase: phaseOfGrant(grant), tier: grant.tier as TrialPlan, startDay, lastDay, endsAt: endsAt.toISOString(), days: daysBetween(startDay, lastDay) + 1 };
}

/** Plan T3/T4: the set-up's trial, or a 422 with `details.reason`. */
export function newTrialOf(config: AccountantTrialConfig | null, request: { days: number; plan?: TrialPlan | undefined }, accountantUserId: string, now: Date) {
  if (!config || config.givingOff) refuse('TRIALS_OFF');
  const phase = trialPhaseOf(now, config.pilotEndsAt);
  const check = validateTrial({ phase, days: request.days, plan: request.plan, cap: trialCapOf(phase, false) });
  if (!check.ok) refuse(check.reason, check.max);
  const startDay = trialStartDayOf(now);
  const expiresAt = trialExpiresAtOf(startDay, request.days);
  const grant = { id: randomUUID(), tier: check.tier, reason: reasonOf(request.days), expiresAt, ...grantFieldsOf(config, phase, accountantUserId) };
  return { grant, view: viewOf(grant, startDay) };
}

export function trialGivenAudit(input: { organizationId: string; accountantUserId: string; grantId: string; view: TrialView; requestId: string | null }): AuditEventInput {
  const { view } = input;
  return {
    organizationId: input.organizationId,
    actorType: 'USER',
    actorId: input.accountantUserId,
    action: TRIAL_AUDIT_GIVEN,
    entityType: 'entitlement_grant',
    entityId: input.grantId,
    metadata: { phase: view.phase, days: view.days, tier: view.tier, lastDay: view.lastDay },
    requestId: input.requestId,
  };
}

const isLive = (g: EntitlementGrantRecord, now: Date) => g.revokedAt === null && (g.expiresAt === null || g.expiresAt > now);

/** One customer's trial from this accountant: the live grant, its first day (the oldest grant they gave), and other live cover. */
export interface CustomerTrialFacts {
  live: EntitlementGrantRecord | null;
  startDay: IsoDate | null;
  otherLive: boolean;
}

export function trialFactsOf(grants: readonly EntitlementGrantRecord[], customerUserId: string, accountantUserId: string, now: Date): CustomerTrialFacts {
  const own = grants.filter((g) => g.userId === customerUserId);
  const given = own.filter((g) => g.givenByUserId === accountantUserId);
  const live = given.filter((g) => isLive(g, now)).sort((a, b) => b.expiresAt!.getTime() - a.expiresAt!.getTime())[0] ?? null;
  const first = given.reduce<Date | null>((min, g) => (min === null || g.createdAt < min ? g.createdAt : min), null);
  return { live, startDay: first ? trialStartDayOf(first) : null, otherLive: own.some((g) => g.givenByUserId !== accountantUserId && isLive(g, now)) };
}

/** Change length is open for a live trial, with trials on, no other cover, and (a pilot trial) the window still open. */
function changeableOf(config: AccountantTrialConfig | null, facts: CustomerTrialFacts, now: Date): boolean {
  if (!config || config.givingOff || !facts.live || facts.otherLive) return false;
  return phaseOfGrant(facts.live) === 'after' || trialPhaseOf(now, config.pilotEndsAt) === 'pilot';
}

export function deskTrialOf(config: AccountantTrialConfig | null, facts: CustomerTrialFacts, lifted: boolean, now: Date): DeskTrialView | null {
  if (!facts.live || !facts.startDay) return null;
  const view = viewOf(facts.live, facts.startDay);
  return { ...view, maxDays: trialCapOf(view.phase, lifted), changeable: changeableOf(config, facts, now) };
}

/**
 * Plan T7: Change length. Refuses 404 without a live trial this accountant gave, 409 TRIAL_OTHER_GRANT under other
 * cover, 403 TRIAL_WINDOW_CLOSED for a pilot trial after the window, and 422 TRIAL_DAYS_RANGE outside 1..cap or a last
 * day before today. Returns the grant to create in the live one's place.
 */
export function changedTrialOf(config: AccountantTrialConfig | null, facts: CustomerTrialFacts, input: { days: number; lifted: boolean; accountantUserId: string; now: Date }) {
  const { days, lifted, accountantUserId, now } = input;
  if (!config || config.givingOff) refuse('TRIALS_OFF');
  if (!facts.live || !facts.startDay) throw new ApiError('NOT_FOUND', 'No trial you gave is running for this customer');
  if (facts.otherLive) throw new ApiError('TRIAL_OTHER_GRANT', 'Another grant covers this customer');
  const phase = phaseOfGrant(facts.live);
  if (phase === 'pilot' && trialPhaseOf(now, config.pilotEndsAt) === 'after') throw new ApiError('TRIAL_WINDOW_CLOSED', 'The pilot window has closed; a running trial keeps its length');
  const cap = trialCapOf(phase, lifted);
  const lastDay = trialLastDayOf(facts.startDay, days);
  if (!Number.isInteger(days) || days < 1 || days > cap || lastDay < trialStartDayOf(now)) refuse('TRIAL_DAYS_RANGE', cap);
  const live = facts.live;
  const grant: Omit<CreateGrantInput, 'audit'> & { givenByUserId: string } = {
    id: randomUUID(),
    userId: live.userId,
    organizationId: null,
    tier: live.tier,
    reason: reasonOf(days),
    expiresAt: trialExpiresAtOf(facts.startDay, days),
    grantedBy: 'accountant',
    cohort: live.cohort,
    referredByUserId: live.referredByUserId,
    givenByUserId: accountantUserId,
    at: now,
  };
  return { grant, fromDays: viewOf(live, facts.startDay).days, view: viewOf({ cohort: grant.cohort ?? null, tier: grant.tier, expiresAt: grant.expiresAt }, facts.startDay) };
}
