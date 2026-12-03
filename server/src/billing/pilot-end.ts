/**
 * MUT-1102 (epic MUT-1101, ADR-381): the pilot's end. Pure date rules, shared by the entitlement (the 7-day grace),
 * GET /v1/billing (`pilot.stage`, `pilotEnded.graceEndsAt` and `.stage`), the mail and push jobs (MUT-1104, MUT-1107)
 * and the operator's Pilot ending list (MUT-1108), so none of them can disagree about a day.
 *
 * Days are Asia/Jerusalem calendar days wherever the server runs (grants end at 23:59:59 local, pilot runbook). This
 * module imports nothing from entitlement.ts or pilot.ts, so both can use it.
 */
import { addDays, daysBetween, todayIn, type IsoDate } from '../dates.js';
import { zonedMidnightUtc } from '../expenses/streak.js';

export const PILOT_TIMEZONE = 'Asia/Jerusalem';
/** Plan T1/T2: the grant's tier is kept for 7 local days after the pilot's last day, then the normal order (Starter). */
export const PILOT_GRACE_DAYS = 7;
/** Plan T4: `grace_over` is reported this long after the grace ends (as long as `pilotEnded` is shown, ADR-330). */
export const PILOT_GRACE_OVER_SHOWN_DAYS = 30;

/**
 * Plan T4. Countdown stages (d30, d14, d7, d1), the pilot's last day (`end`), the grace (`grace`), and after it
 * (`grace_over`). The mails (MUT-1104) send d30, d14, d7, d1, end and grace_over; `grace` is a state, not a mail.
 */
export const PILOT_STAGES = ['d30', 'd14', 'd7', 'd1', 'end', 'grace', 'grace_over'] as const;
export type PilotStage = (typeof PILOT_STAGES)[number];

/** Smallest first: the first window that holds the days left is the stage. */
const COUNTDOWN: ReadonlyArray<readonly [PilotStage, number]> = [
  ['d1', 1],
  ['d7', 7],
  ['d14', 14],
  ['d30', 30],
];

const DAY_MS = 24 * 60 * 60 * 1000;
const SECOND_MS = 1000;

/**
 * The pilot's last local day: the day of the instant just before `endsAt`, so a grant ending at local midnight covers
 * the day before it, and one ending at 23:59:59 covers that day.
 */
export function pilotLastDayOf(endsAt: Date): IsoDate {
  return todayIn(PILOT_TIMEZONE, new Date(endsAt.getTime() - 1));
}

/**
 * Plan T2: the end of the Asia/Jerusalem day PILOT_GRACE_DAYS after the pilot's last day, at 23:59:59 local like the
 * grants themselves. A pilot whose last day is 28 Jan keeps its tier through 4 Feb; the grace ends at 4 Feb 23:59:59.
 */
export function pilotGraceEndsAtOf(endsAt: Date): Date {
  const dayAfterGrace = addDays(pilotLastDayOf(endsAt), PILOT_GRACE_DAYS + 1);
  return new Date(zonedMidnightUtc(dayAfterGrace, PILOT_TIMEZONE).getTime() - SECOND_MS);
}

/** True from `endsAt` (inclusive) to the grace's end (exclusive): the grant's tier is still kept. */
export function inPilotGrace(endsAt: Date, now: Date): boolean {
  return endsAt <= now && now < pilotGraceEndsAtOf(endsAt);
}

export interface PilotStageInput {
  /** When this grant was created: a stage longer than the days the grant had then is never reached. */
  createdAt: Date;
  /** The grant's expiry. */
  endsAt: Date;
}

/**
 * Plan T4 and the review's extension fix: where a pilot grant that ends by expiry stands at `now`, on local days.
 *
 *   daysLeft = lastDay − today:  > 30 → null, 15..30 → d30, 8..14 → d14, 2..7 → d7, 1 → d1, 0 → end (the last day)
 *   from endsAt to graceEndsAt → grace; after it → grace_over for PILOT_GRACE_OVER_SHOWN_DAYS, then null.
 *
 * A countdown stage whose number is larger than the days the grant had left on the day it was created is skipped
 * (null): a 10-day extension never says "30 days left" or "14 days left". A revoked grant has no stage (a revoke ends
 * the pilot at once, with no grace and no series); callers don't ask.
 */
export function pilotStageOf(grant: PilotStageInput, now: Date): PilotStage | null {
  const graceEndsAt = pilotGraceEndsAtOf(grant.endsAt);
  if (now >= graceEndsAt) return now.getTime() - graceEndsAt.getTime() <= PILOT_GRACE_OVER_SHOWN_DAYS * DAY_MS ? 'grace_over' : null;
  if (now >= grant.endsAt) return 'grace';
  const lastDay = pilotLastDayOf(grant.endsAt);
  const daysLeft = daysBetween(todayIn(PILOT_TIMEZONE, now), lastDay);
  if (daysLeft <= 0) return 'end';
  const daysAtCreation = daysBetween(todayIn(PILOT_TIMEZONE, grant.createdAt), lastDay);
  for (const [stage, days] of COUNTDOWN) {
    if (daysLeft <= days) return days <= daysAtCreation ? stage : null;
  }
  return null;
}
