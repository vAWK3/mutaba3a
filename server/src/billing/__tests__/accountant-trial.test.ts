import { describe, expect, it } from 'vitest';
import {
  TRIAL_AFTER_DAYS,
  TRIAL_LIFTED_DAYS,
  TRIAL_PILOT_DAYS,
  trialCapOf,
  trialExpiresAtOf,
  trialLastDayOf,
  trialPhaseOf,
  trialPilotEndsAtOf,
  trialStartDayOf,
  validateTrial,
} from '../accountant-trial.js';

// MUT-1352 (epic MUT-1351, plan T2): the accountant's trial, as pure rules.
const PILOT_ENDS_AT = trialPilotEndsAtOf('2027-02-01');

describe('trialPilotEndsAtOf', () => {
  it('reads the date as 00:00 Asia/Jerusalem (UTC+2 in winter)', () => {
    expect(PILOT_ENDS_AT.toISOString()).toBe('2027-01-31T22:00:00.000Z');
  });
});

describe('trialPhaseOf', () => {
  it('is the pilot up to 31 Jan 23:59:59 Jerusalem', () => {
    expect(trialPhaseOf(new Date('2027-01-31T21:59:59Z'), PILOT_ENDS_AT)).toBe('pilot');
  });

  it('is after the pilot from 1 Feb 00:00 Jerusalem', () => {
    expect(trialPhaseOf(new Date('2027-01-31T22:00:00Z'), PILOT_ENDS_AT)).toBe('after');
  });

  it('is after the pilot at 22:30 UTC on 31 Jan, already 1 Feb in Jerusalem', () => {
    expect(trialPhaseOf(new Date('2027-01-31T22:30:00Z'), PILOT_ENDS_AT)).toBe('after');
  });
});

describe('trialCapOf', () => {
  it('is 60 in the pilot, 90 once the operator lifts it', () => {
    expect(trialCapOf('pilot', false)).toBe(TRIAL_PILOT_DAYS);
    expect(trialCapOf('pilot', true)).toBe(TRIAL_LIFTED_DAYS);
    expect([TRIAL_PILOT_DAYS, TRIAL_LIFTED_DAYS]).toEqual([60, 90]);
  });

  it('is 30 after the pilot, whatever the lift', () => {
    expect(trialCapOf('after', false)).toBe(TRIAL_AFTER_DAYS);
    expect(trialCapOf('after', true)).toBe(30);
  });
});

describe('trial days', () => {
  it('counts the set-up day as day 1, in Jerusalem, even at 23:50 local', () => {
    // 23:50 Jerusalem on 7 Dec = 21:50 UTC.
    const start = trialStartDayOf(new Date('2026-12-07T21:50:00Z'));
    expect(start).toBe('2026-12-07');
    expect(trialLastDayOf(start, 1)).toBe('2026-12-07');
    expect(trialLastDayOf(start, 60)).toBe('2027-02-04');
  });

  it('takes the next day once Jerusalem has passed midnight', () => {
    expect(trialStartDayOf(new Date('2026-12-07T22:10:00Z'))).toBe('2026-12-08');
  });

  it('ends the grant at 23:59:59 Jerusalem on the last day, like every pilot grant', () => {
    expect(trialExpiresAtOf('2026-12-07', 1).toISOString()).toBe('2026-12-07T21:59:59.000Z');
    expect(trialExpiresAtOf('2026-12-07', 60).toISOString()).toBe('2027-02-04T21:59:59.000Z');
  });

  it('follows summer time (UTC+3)', () => {
    expect(trialExpiresAtOf('2027-04-01', 30).toISOString()).toBe('2027-04-30T20:59:59.000Z');
  });
});

describe('validateTrial', () => {
  it('gives a pilot trial Business, with or without the plan named', () => {
    expect(validateTrial({ phase: 'pilot', days: 60, plan: undefined, cap: 60 })).toEqual({ ok: true, tier: 'BUSINESS' });
    expect(validateTrial({ phase: 'pilot', days: 1, plan: 'BUSINESS', cap: 60 })).toEqual({ ok: true, tier: 'BUSINESS' });
  });

  it('refuses another plan in the pilot', () => {
    expect(validateTrial({ phase: 'pilot', days: 30, plan: 'SOLO', cap: 60 })).toEqual({ ok: false, reason: 'TRIAL_PLAN_PILOT', max: 60 });
  });

  it('refuses days over the cap or under one', () => {
    expect(validateTrial({ phase: 'pilot', days: 61, plan: undefined, cap: 60 })).toEqual({ ok: false, reason: 'TRIAL_DAYS_RANGE', max: 60 });
    expect(validateTrial({ phase: 'pilot', days: 0, plan: undefined, cap: 60 })).toEqual({ ok: false, reason: 'TRIAL_DAYS_RANGE', max: 60 });
    expect(validateTrial({ phase: 'after', days: 31, plan: 'SOLO', cap: 30 })).toEqual({ ok: false, reason: 'TRIAL_DAYS_RANGE', max: 30 });
  });

  it('allows 90 in the pilot once lifted', () => {
    expect(validateTrial({ phase: 'pilot', days: 90, plan: undefined, cap: 90 })).toEqual({ ok: true, tier: 'BUSINESS' });
  });

  it('needs a plan after the pilot and gives that plan', () => {
    expect(validateTrial({ phase: 'after', days: 30, plan: undefined, cap: 30 })).toEqual({ ok: false, reason: 'TRIAL_PLAN_REQUIRED', max: 30 });
    expect(validateTrial({ phase: 'after', days: 30, plan: 'FIRM', cap: 30 })).toEqual({ ok: true, tier: 'FIRM' });
    expect(validateTrial({ phase: 'after', days: 14, plan: 'SOLO', cap: 30 })).toEqual({ ok: true, tier: 'SOLO' });
  });
});
