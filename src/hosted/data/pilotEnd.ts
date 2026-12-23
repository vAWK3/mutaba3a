import type { BillingOverview, Me, Schemas } from '../api/client';
import { daysLeft } from './billingView';
import { pilotCohortOf } from '../analytics/portalAnalytics';
import { billingPilotEndedOf, billingPilotOf } from './pilot';

/**
 * MUT-1106 (epic MUT-1101, ADR-388, ux.md layout A): the pilot's last month as the portal reads it. Pure. The server
 * decides the stage (`pilot.stage`, `pilotEnded.stage`, Asia/Jerusalem days) and every number (`pilotRecap`); nothing
 * here counts or prices. The whole feature is behind the server's PILOT_END: with it off `stage` is absent and
 * `pilotRecap` is absent, so none of this shows.
 */

export type PilotStage = NonNullable<Schemas['PilotStage']>;
export type PilotRecap = Schemas['BillingPilotRecap'];

/** The stages a mail names in `?pilot_mail=` (contract 2.29.0: grace itself has no mail). */
export const PILOT_MAIL_STAGES = ['d30', 'd14', 'd7', 'd1', 'end', 'grace_over'] as const;
export type PilotMailStage = (typeof PILOT_MAIL_STAGES)[number];

export function parsePilotMail(value: unknown): PilotMailStage | undefined {
  return PILOT_MAIL_STAGES.find((s) => s === value);
}

/** The contract's `stage` enum has no `grace`: events send no stage in the grace. */
export function analyticsStageOf(stage: PilotStage | null | undefined): PilotMailStage | undefined {
  return PILOT_MAIL_STAGES.find((s) => s === stage);
}

/** Design D7: the Home line can't be hidden in the last 3 days nor in the grace. */
export const PILOT_LINE_LAST_DAYS = 3;
/** Design D7: from 7 days the line turns butter. */
export const PILOT_LINE_STRONG_DAYS = 7;
/** The recap's co-owner view has no stage of its own: the line shows from 30 days before the shared end. */
const CO_OWNER_LINE_DAYS = 30;

export type PilotEndNotice =
  | { kind: 'running'; stage: PilotStage; endsAt: string; daysLeft: number; strong: boolean; dismissible: boolean; manager: null }
  | { kind: 'grace'; starterOn: string; strong: true; dismissible: false; manager: null }
  /** A co-owner: the creator's pilot covers their shared profile; they see the date and who manages it, no plan action. */
  | { kind: 'coOwner'; endsAt: string; daysLeft: number; strong: boolean; dismissible: boolean; manager: string };

/** PILOT_END is on exactly when GET /v1/billing carries `pilotRecap` (null or not): the server leaves the key out otherwise. */
export function pilotEndOn(billing: Partial<Pick<BillingOverview, 'pilotRecap'>> | null | undefined): boolean {
  return billing?.pilotRecap !== undefined;
}

/**
 * A co-owner of a Business profile that the creator's ending operator grant covers (from /v1/me alone: the billing
 * read has no pilot for them). `manager` is the creator's name, else their email.
 */
export function coOwnedPilotOf(me: Pick<Me, 'profiles' | 'user'>): { until: string; manager: string } | null {
  for (const profile of me.profiles ?? []) {
    const owners = profile.owners;
    const until = profile.billing?.until;
    if (!profile.owned || !owners || owners.length < 2 || profile.billing?.source !== 'OPERATOR' || !until) continue;
    const creator = owners.find((o) => o.creator);
    if (!creator || creator.userId === me.user.id) continue;
    return { until, manager: creator.name ?? creator.email };
  }
  return null;
}

/** The Home line's state, or null: no PILOT_END, no pilot, more than 30 days out, or after the grace. */
export function pilotEndNoticeOf(billing: BillingOverview | null | undefined, me: Pick<Me, 'profiles' | 'user'>, now: Date): PilotEndNotice | null {
  if (!billing || !pilotEndOn(billing)) return null;
  const pilot = billingPilotOf(billing);
  if (pilot) {
    if (!pilot.stage) return null;
    const left = daysLeft(pilot.endsAt, now);
    return { kind: 'running', stage: pilot.stage, endsAt: pilot.endsAt, daysLeft: left, strong: left <= PILOT_LINE_STRONG_DAYS, dismissible: left > PILOT_LINE_LAST_DAYS, manager: null };
  }
  const ended = billingPilotEndedOf(billing);
  if (ended) return ended.stage === 'grace' && ended.graceEndsAt ? { kind: 'grace', starterOn: nextDayOf(ended.graceEndsAt), strong: true, dismissible: false, manager: null } : null;
  const shared = coOwnedPilotOf(me);
  if (!shared) return null;
  const left = daysLeft(shared.until, now);
  if (left > CO_OWNER_LINE_DAYS) return null;
  return { kind: 'coOwner', endsAt: shared.until, daysLeft: left, strong: left <= PILOT_LINE_STRONG_DAYS, dismissible: left > PILOT_LINE_LAST_DAYS, manager: shared.manager };
}

/** "Starter on <date>": the day after the grace's last instant (23:59:59 local), in the same instant's own day. */
export function nextDayOf(graceEndsAt: string): string {
  return new Date(new Date(graceEndsAt).getTime() + 1000).toISOString();
}

/** What a button says it opens: a creator in a sellable state with plans on offer picks a plan; everyone else sees the panel. */
export function pilotTierOf(billing: Pick<BillingOverview, 'currentPlan'>): 'solo' | 'business' | 'firm' | null {
  const plan = billing.currentPlan;
  return plan === 'solo' || plan === 'business' || plan === 'firm' ? plan : null;
}

// ---- The recap card --------------------------------------------------------------------------------------------

export type RecapTime = { unit: 'hours'; n: number } | { unit: 'minutes'; n: number } | null;

/** Design D4: hours rounded down ("about 3 hours"), minutes under one hour; nothing when zero. */
export function recapTimeOf(minutesSaved: number): RecapTime {
  if (minutesSaved >= 60) return { unit: 'hours', n: Math.floor(minutesSaved / 60) };
  return minutesSaved > 0 ? { unit: 'minutes', n: minutesSaved } : null;
}

/** Design F9: a count of 0 hides its line, and a recap with nothing counted shows no card at all. */
export function recapShownOf(recap: PilotRecap | null | undefined): recap is PilotRecap {
  return !!recap && (recap.transactions > 0 || recap.allocationNumbers > 0 || recap.minutesSaved > 0);
}

export function pilotRecapOf(billing: Partial<Pick<BillingOverview, 'pilotRecap'>> | null | undefined): PilotRecap | null {
  // The generated type is a loose union with `unknown` (nullable and optional on the wire).
  return ((billing?.pilotRecap ?? null) as PilotRecap | null) ?? null;
}

// ---- The recap sheet (MUT-1697, moments catalog 1.9.0) -----------------------------------------------------------

/** The stages the 7-day recap sheet can open in: from 7 days before the end to the end day (the server's `stage`). */
export const PILOT_RECAP_SHEET_STAGES = ['d7', 'd1', 'end'] as const;

export interface PilotRecapSheet {
  recap: PilotRecap;
  /** The Home line's own state, whose text titles the sheet. */
  notice: PilotEndNotice;
  /** A co-owner: set to the creator's name, no plan action. Null for the creator. */
  manager: string | null;
}

/**
 * The `pilot_recap_due` detector: PILOT_END is on, the pilot's `stage` is d7, d1 or end, the recap would show a card, and
 * the person has neither paid nor been revoked (then there is no running pilot). The server's ledger keeps it to once
 * per person (`ONCE_MOMENTS`). A co-owner gets the shared recap and the creator's name.
 */
export function pilotRecapSheetOf(billing: BillingOverview | null | undefined, me: Pick<Me, 'profiles' | 'user'>, now: Date): PilotRecapSheet | null {
  if (!billing || !pilotEndOn(billing)) return null;
  const notice = pilotEndNoticeOf(billing, me, now);
  if (!notice) return null;
  const inWindow = (stage: PilotStage | null | undefined) => PILOT_RECAP_SHEET_STAGES.some((s) => s === stage);
  const pilot = billingPilotOf(billing);
  if (pilot) {
    const recap = pilotRecapOf(billing);
    return notice.kind === 'running' && inWindow(pilot.stage) && recapShownOf(recap) ? { recap, notice, manager: null } : null;
  }
  const shared = (billing.sharedPilotRecap ?? null) as Schemas['BillingSharedPilotRecap'] | null;
  const owned = coOwnedPilotOf(me);
  if (notice.kind === 'coOwner' && shared && owned && inWindow(shared.stage) && recapShownOf(shared)) return { recap: shared, notice, manager: owned.manager };
  return null;
}

// ---- The "now on Starter" sheet (MUT-1697 M2, moments catalog 1.9.0) ---------------------------------------------

export interface PilotStarterSheet {
  /** What the pilot recorded, when anything was counted; the sheet's figures. */
  recap: PilotRecap | null;
  /** What Starter no longer includes, only what the person used. */
  drops: PilotRecap['starterDrops'];
}

/**
 * The `pilot_starter_due` detector: PILOT_END is on and the pilot's grace is over (`pilotEnded.stage` is `grace_over`, shown
 * for 30 days) with no pilot running. The server's ledger keeps it to once per person across devices (`ONCE_MOMENTS`), and
 * a person who paid or was revoked has no `pilotEnded` in that stage. Creators only: a co-owner's read has no `pilotEnded`.
 */
export function pilotStarterSheetOf(billing: BillingOverview | null | undefined): PilotStarterSheet | null {
  if (!billing || !pilotEndOn(billing) || billingPilotOf(billing)) return null;
  if (billingPilotEndedOf(billing)?.stage !== 'grace_over') return null;
  const recap = pilotRecapOf(billing);
  return { recap: recapShownOf(recap) ? recap : null, drops: recap?.starterDrops ?? [] };
}

/** MUT-1215: the grace is over and no client has reported it yet: this one reports it (and sends `pilot_dropped_to_starter` on `first: true`). */
export function droppedSeenPending(billing: BillingOverview | null | undefined): boolean {
  if (!billing || !pilotEndOn(billing) || billingPilotOf(billing)) return false;
  const ended = billingPilotEndedOf(billing);
  return ended?.stage === 'grace_over' && ended.droppedSeenAt === null;
}

/**
 * MUT-1694: the operator slug of the pilot this person is on, if any, for the `pilot_cohort` stamped on every event:
 * a running pilot, one in its grace or just ended, or the shared pilot a co-owner's profile sits under. Null for everyone else.
 */
export function testerCohortSlugOf(billing: BillingOverview | null | undefined): string | null {
  if (!billing) return null;
  const shared = (billing.sharedPilotRecap ?? null) as Schemas['BillingSharedPilotRecap'] | null;
  return billingPilotOf(billing)?.cohort ?? billingPilotEndedOf(billing)?.cohort ?? shared?.cohort ?? null;
}

// ---- Hiding the Home line for 3 days --------------------------------------------------------------------------

const HIDE_STORE = 'mutaba3a-pilot-line-hidden';
const HIDE_MS = 3 * 24 * 60 * 60 * 1000;

/** Per-viewer convenience (DESIGN: never state that must persist): a blocked store only means the line stays. */
export function pilotLineHidden(userId: string, now: Date): boolean {
  try {
    const until = (JSON.parse(localStorage.getItem(HIDE_STORE) ?? '{}') as Record<string, number>)[userId];
    return typeof until === 'number' && until > now.getTime();
  } catch {
    return false;
  }
}

export function hidePilotLine(userId: string, now: Date): void {
  try {
    const all = JSON.parse(localStorage.getItem(HIDE_STORE) ?? '{}') as Record<string, number>;
    localStorage.setItem(HIDE_STORE, JSON.stringify({ ...all, [userId]: now.getTime() + HIDE_MS }));
  } catch {
    // Nothing to do: the line simply stays.
  }
}

// ---- Events (MUT-1109 contract 2.29.0) ------------------------------------------------------------------------

/** What the funnel events share: the cohort slug as the contract spells it, and the stage when the contract has one. */
export function pilotEventContext(billing: BillingOverview | null | undefined): { cohort: string; stage?: PilotMailStage } | null {
  if (!billing || !pilotEndOn(billing)) return null;
  const pilot = billingPilotOf(billing);
  const ended = billingPilotEndedOf(billing);
  const source = pilot ?? ended;
  if (!source) return null;
  const stage = analyticsStageOf(source.stage);
  return { cohort: pilotCohortOf(source.cohort), ...(stage ? { stage } : {}) };
}

export interface PilotCheckoutMemory {
  plan: string;
  interval: string;
  offer: string;
  cohort: string;
  stage?: string;
}

const CHECKOUT_STORE = 'mutaba3a-pilot-checkout';

/** The Checkout leaves the page: remember what started it, so the return's confirmation can say `pilot_converted` once. */
export function rememberPilotCheckout(memory: PilotCheckoutMemory): void {
  try {
    sessionStorage.setItem(CHECKOUT_STORE, JSON.stringify(memory));
  } catch {
    // The conversion event is a convenience; nothing else depends on it.
  }
}

/** MUT-1699: whether the Checkout that is returning started from a pilot conversion (read, not taken: `pilot_converted` takes it). */
export function pilotCheckoutPending(): boolean {
  try {
    return sessionStorage.getItem(CHECKOUT_STORE) !== null;
  } catch {
    return false;
  }
}

export function takePilotCheckout(): PilotCheckoutMemory | null {
  try {
    const raw = sessionStorage.getItem(CHECKOUT_STORE);
    sessionStorage.removeItem(CHECKOUT_STORE);
    return raw ? (JSON.parse(raw) as PilotCheckoutMemory) : null;
  } catch {
    return null;
  }
}
