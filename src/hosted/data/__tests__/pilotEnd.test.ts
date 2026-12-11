import { beforeEach, describe, expect, it } from 'vitest';
import type { BillingOverview, Me } from '../../api/client';
import { coOwnedPilotOf, hidePilotLine, parsePilotMail, pilotEndNoticeOf, pilotEventContext, pilotLineHidden, pilotRecapSheetOf, recapShownOf, recapTimeOf, type PilotRecap } from '../pilotEnd';

/** MUT-1106 (epic MUT-1101): the pilot's last month as the portal reads it. Pure; the server decides stages and numbers. */

const NOW = new Date('2027-02-14T09:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();
const ME_ID = '99999999-9999-4999-8999-999999999999';

const pilot = (over: Record<string, unknown> = {}) => ({ cohort: 'dec-2026', startedAt: iso(-40), endsAt: iso(14), welcomeSeenAt: null, pricesExpected: false, plans: [], stage: 'd14', ...over });
const overview = (over: Record<string, unknown> = {}) => ({ currentPlan: 'business', pilotRecap: null, ...over }) as unknown as BillingOverview;
const me = (profiles: unknown[] = []) => ({ user: { id: ME_ID, status: 'ACTIVE' }, profiles }) as unknown as Pick<Me, 'profiles' | 'user'>;

describe('pilotEndNoticeOf', () => {
  it('nothing without PILOT_END (the server leaves pilotRecap out) or without a stage', () => {
    expect(pilotEndNoticeOf(overview({ pilot: pilot(), pilotRecap: undefined }), me(), NOW)).toBeNull();
    expect(pilotEndNoticeOf(overview({ pilot: pilot({ stage: null }) }), me(), NOW)).toBeNull();
    expect(pilotEndNoticeOf(overview({ pilot: pilot({ stage: undefined }) }), me(), NOW)).toBeNull();
  });

  it('30 to 8 days: calm, can be hidden', () => {
    expect(pilotEndNoticeOf(overview({ pilot: pilot({ stage: 'd30', endsAt: iso(29) }) }), me(), NOW)).toMatchObject({ kind: 'running', strong: false, dismissible: true, daysLeft: 29 });
    expect(pilotEndNoticeOf(overview({ pilot: pilot({ stage: 'd14', endsAt: iso(8) }) }), me(), NOW)).toMatchObject({ strong: false });
  });

  it('7 days: butter, still hideable; the last 3 days cannot be hidden', () => {
    expect(pilotEndNoticeOf(overview({ pilot: pilot({ stage: 'd7', endsAt: iso(7) }) }), me(), NOW)).toMatchObject({ strong: true, dismissible: true });
    expect(pilotEndNoticeOf(overview({ pilot: pilot({ stage: 'd7', endsAt: iso(3) }) }), me(), NOW)).toMatchObject({ strong: true, dismissible: false });
    expect(pilotEndNoticeOf(overview({ pilot: pilot({ stage: 'd1', endsAt: iso(0.4) }) }), me(), NOW)).toMatchObject({ dismissible: false, daysLeft: 1 });
  });

  it('the grace: "Starter on" the day after, never hideable', () => {
    const graceEndsAt = '2027-03-07T21:59:59.000Z';
    const notice = pilotEndNoticeOf(overview({ pilotEnded: { cohort: 'dec-2026', endedAt: iso(-3), graceEndsAt, stage: 'grace' } }), me(), NOW);
    expect(notice).toEqual({ kind: 'grace', starterOn: '2027-03-07T22:00:00.000Z', strong: true, dismissible: false, manager: null });
  });

  it('after the grace, and for a revoked pilot (no grace): nothing', () => {
    expect(pilotEndNoticeOf(overview({ pilotEnded: { cohort: 'dec-2026', endedAt: iso(-9), graceEndsAt: iso(-2), stage: 'grace_over' } }), me(), NOW)).toBeNull();
    expect(pilotEndNoticeOf(overview({ pilotEnded: { cohort: 'dec-2026', endedAt: iso(-1) } }), me(), NOW)).toBeNull();
  });
});

describe('a co-owner', () => {
  const shared = (until: string | null, creatorId = 'c1') => [
    {
      owned: true,
      owners: [
        { userId: creatorId, name: 'Sima Khoury', email: 'sima@x.test', creator: true },
        { userId: ME_ID, name: 'Rami', email: 'rami@x.test', creator: false },
      ],
      billing: { state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until },
    },
  ];

  it('reads the creator as the manager, from /v1/me alone', () => {
    expect(coOwnedPilotOf(me(shared(iso(20))))).toEqual({ until: iso(20), manager: 'Sima Khoury' });
    expect(coOwnedPilotOf(me(shared(iso(20), ME_ID)))).toBeNull();
    expect(coOwnedPilotOf(me(shared(null)))).toBeNull();
  });

  it('gets the line only inside 30 days, only with PILOT_END on, and no pay action', () => {
    expect(pilotEndNoticeOf(overview(), me(shared(iso(20))), NOW)).toMatchObject({ kind: 'coOwner', manager: 'Sima Khoury', strong: false });
    expect(pilotEndNoticeOf(overview(), me(shared(iso(40))), NOW)).toBeNull();
    expect(pilotEndNoticeOf(overview({ pilotRecap: undefined }), me(shared(iso(20))), NOW)).toBeNull();
  });
});

describe('the recap', () => {
  const recap = (over: Partial<PilotRecap> = {}): PilotRecap => ({ from: iso(-40), to: iso(0), transactions: 137, allocationNumbers: 41, minutesSaved: 400, rows: [], starterDrops: [], ...over });

  it('hours rounded down, minutes under an hour, nothing at zero', () => {
    expect(recapTimeOf(400)).toEqual({ unit: 'hours', n: 6 });
    expect(recapTimeOf(119)).toEqual({ unit: 'hours', n: 1 });
    expect(recapTimeOf(40)).toEqual({ unit: 'minutes', n: 40 });
    expect(recapTimeOf(0)).toBeNull();
  });

  it('no card when nothing was counted', () => {
    expect(recapShownOf(recap())).toBe(true);
    expect(recapShownOf(recap({ transactions: 0, allocationNumbers: 0, minutesSaved: 0 }))).toBe(false);
    expect(recapShownOf(null)).toBe(false);
  });
});

describe('events', () => {
  it('the cohort is the contract value, the stage is left out in the grace', () => {
    expect(pilotEventContext(overview({ pilot: pilot({ stage: 'd7' }) }))).toEqual({ cohort: 'dec_2026', stage: 'd7' });
    expect(pilotEventContext(overview({ pilot: pilot({ cohort: 'spring-2027', stage: 'd7' }) }))).toEqual({ cohort: 'other', stage: 'd7' });
    expect(pilotEventContext(overview({ pilotEnded: { cohort: 'dec-2026', endedAt: iso(-1), stage: 'grace', graceEndsAt: iso(6) } }))).toEqual({ cohort: 'dec_2026' });
    expect(pilotEventContext(overview({ pilot: pilot(), pilotRecap: undefined }))).toBeNull();
  });

  it('reads only the stages a mail names', () => {
    expect(parsePilotMail('d7')).toBe('d7');
    expect(parsePilotMail('grace')).toBeUndefined();
    expect(parsePilotMail('x')).toBeUndefined();
  });
});

describe('hiding the line', () => {
  beforeEach(() => localStorage.clear());

  it('holds for 3 days on this device, per person', () => {
    expect(pilotLineHidden('u', NOW)).toBe(false);
    hidePilotLine('u', NOW);
    expect(pilotLineHidden('u', new Date(NOW.getTime() + 2 * DAY))).toBe(true);
    expect(pilotLineHidden('u', new Date(NOW.getTime() + 3 * DAY + 1000))).toBe(false);
    expect(pilotLineHidden('someone-else', NOW)).toBe(false);
  });
});

describe('pilotRecapSheetOf (the pilot_recap_due detector, MUT-1697)', () => {
  const RECAP: PilotRecap = { from: iso(-40), to: iso(0), transactions: 137, allocationNumbers: 41, minutesSaved: 400, rows: [], starterDrops: [] };
  const owner = overview({ pilot: pilot({ stage: 'd7', endsAt: iso(6) }), pilotRecap: RECAP });

  it('due for the creator from 7 days to the end day, with the numbers and no manager', () => {
    for (const stage of ['d7', 'd1', 'end'] as const) {
      const sheet = pilotRecapSheetOf(overview({ pilot: pilot({ stage, endsAt: iso(stage === 'd7' ? 6 : 0.5) }), pilotRecap: RECAP }), me(), NOW);
      expect(sheet, stage).toMatchObject({ manager: null, recap: { transactions: 137 }, notice: { kind: 'running' } });
    }
  });

  it('not before 7 days, not in the grace, not with PILOT_END off, not with nothing to show', () => {
    expect(pilotRecapSheetOf(overview({ pilot: pilot({ stage: 'd14' }), pilotRecap: RECAP }), me(), NOW)).toBeNull();
    expect(pilotRecapSheetOf(overview({ pilot: pilot({ stage: 'd30' }), pilotRecap: RECAP }), me(), NOW)).toBeNull();
    expect(pilotRecapSheetOf(overview({ pilotEnded: { cohort: 'dec-2026', endedAt: iso(-2), graceEndsAt: iso(5), stage: 'grace' }, pilotRecap: RECAP }), me(), NOW)).toBeNull();
    expect(pilotRecapSheetOf(overview({ pilot: pilot({ stage: 'd7' }), pilotRecap: undefined }), me(), NOW)).toBeNull();
    expect(pilotRecapSheetOf(overview({ pilot: pilot({ stage: 'd7' }), pilotRecap: { ...RECAP, transactions: 0, allocationNumbers: 0, minutesSaved: 0 } }), me(), NOW)).toBeNull();
    expect(pilotRecapSheetOf(null, me(), NOW)).toBeNull();
  });

  it('not after paying or a revoke: there is no running pilot then', () => {
    expect(pilotRecapSheetOf(overview({ pilot: null, pilotRecap: RECAP }), me(), NOW)).toBeNull();
    expect(owner).toBeTruthy();
  });

  it('a co-owner gets the shared recap and the creator’s name', () => {
    const shared = { ...RECAP, cohort: 'dec-2026', endsAt: iso(5), stage: 'd7' };
    const profiles = [{ owned: true, owners: [{ userId: 'creator', creator: true, name: 'Dana', email: 'd@x.co' }, { userId: ME_ID }], billing: { source: 'OPERATOR', until: iso(5) } }];
    const sheet = pilotRecapSheetOf(overview({ pilotRecap: null, sharedPilotRecap: shared }), me(profiles), NOW);
    expect(sheet).toMatchObject({ manager: 'Dana', notice: { kind: 'coOwner' } });
    expect(pilotRecapSheetOf(overview({ pilotRecap: null, sharedPilotRecap: { ...shared, stage: 'd14' } }), me(profiles), NOW)).toBeNull();
  });
});
