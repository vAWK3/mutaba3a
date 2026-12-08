/**
 * MUT-1352 (epic MUT-1351, ADR-469, plan T2): the free trial an approved accountant gives a customer at set-up. Pure
 * rules, no I/O, shared by the set-up, Change length, the desk list and GET /v1/billing.
 *
 * Two phases split at ACCOUNTANT_TRIAL_PILOT_ENDS_AT (00:00 Asia/Jerusalem, default 1 Feb 2027):
 *   pilot  Business, 1 to 60 days (90 once the operator gives the customer `trial_cap_90`), a pilot grant (cohort).
 *   after  a plan the accountant chooses (Solo, Business, Firm), 1 to 30 days, a plain grant.
 * Days are Asia/Jerusalem calendar days; the set-up day is day 1. The grant ends at 23:59:59 local on the last day,
 * like every pilot grant (pilot-end.ts), so `pilotLastDayOf(expiresAt)` gives the same last day.
 */
import { addDays, todayIn, type IsoDate } from '../dates.js';
import { zonedMidnightUtc } from '../expenses/streak.js';
import { PILOT_TIMEZONE } from './pilot-end.js';

export const TRIAL_TIMEZONE = PILOT_TIMEZONE;
export const TRIAL_PILOT_DAYS = 60;
export const TRIAL_LIFTED_DAYS = 90;
export const TRIAL_AFTER_DAYS = 30;
export const TRIAL_PLANS = ['SOLO', 'BUSINESS', 'FIRM'] as const;

export type TrialPhase = 'pilot' | 'after';
export type TrialPlan = (typeof TRIAL_PLANS)[number];
export type TrialRefusal = 'TRIAL_DAYS_RANGE' | 'TRIAL_PLAN_REQUIRED' | 'TRIAL_PLAN_PILOT';

const SECOND_MS = 1000;

/** The pilot window's end: the configured date at 00:00 Asia/Jerusalem. */
export function trialPilotEndsAtOf(day: IsoDate): Date {
  return zonedMidnightUtc(day, TRIAL_TIMEZONE);
}

export function trialPhaseOf(now: Date, pilotEndsAt: Date): TrialPhase {
  return now < pilotEndsAt ? 'pilot' : 'after';
}

/** `lifted` is the customer's `trial_cap_90` feature; it counts only in the pilot. */
export function trialCapOf(phase: TrialPhase, lifted: boolean): number {
  if (phase === 'after') return TRIAL_AFTER_DAYS;
  return lifted ? TRIAL_LIFTED_DAYS : TRIAL_PILOT_DAYS;
}

export function trialStartDayOf(at: Date): IsoDate {
  return todayIn(TRIAL_TIMEZONE, at);
}

export function trialLastDayOf(startDay: IsoDate, days: number): IsoDate {
  return addDays(startDay, days - 1);
}

/** The grant's `expiresAt`: 23:59:59 Asia/Jerusalem on the last covered day. */
export function trialExpiresAtOf(startDay: IsoDate, days: number): Date {
  return new Date(zonedMidnightUtc(addDays(startDay, days), TRIAL_TIMEZONE).getTime() - SECOND_MS);
}

export type TrialCheck = { ok: true; tier: TrialPlan } | { ok: false; reason: TrialRefusal; max: number };

/** In the pilot the plan is Business (named or not); after it a plan is required. Then 1..cap days. */
export function validateTrial(input: { phase: TrialPhase; days: number; plan: TrialPlan | undefined; cap: number }): TrialCheck {
  const { phase, days, plan, cap } = input;
  if (phase === 'pilot' && plan !== undefined && plan !== 'BUSINESS') return { ok: false, reason: 'TRIAL_PLAN_PILOT', max: cap };
  if (phase === 'after' && plan === undefined) return { ok: false, reason: 'TRIAL_PLAN_REQUIRED', max: cap };
  if (!Number.isInteger(days) || days < 1 || days > cap) return { ok: false, reason: 'TRIAL_DAYS_RANGE', max: cap };
  return { ok: true, tier: plan ?? 'BUSINESS' };
}
