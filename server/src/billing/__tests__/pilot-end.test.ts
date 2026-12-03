import { describe, expect, it } from 'vitest';
import { inPilotGrace, PILOT_GRACE_DAYS, pilotGraceEndsAtOf, pilotLastDayOf, pilotStageOf } from '../pilot-end.js';

/**
 * MUT-1102 (epic MUT-1101, ADR-388, plan T2/T4): the pilot's stages and its 7-day grace, on Asia/Jerusalem days
 * wherever the server runs. Every instant below is UTC; the comment gives the Jerusalem wall clock (+02 in winter,
 * +03 from 26 Mar 2027 02:00).
 */
const ENDS = new Date('2027-01-28T21:59:59Z'); // 28 Jan 23:59:59, the runbook's end of a dec-2026 pilot
const CREATED = new Date('2026-11-29T10:00:00Z'); // a 60-day pilot
const stage = (now: string, createdAt = CREATED, endsAt = ENDS) => pilotStageOf({ createdAt, endsAt }, new Date(now));

describe('pilotLastDayOf and pilotGraceEndsAtOf (plan T2)', () => {
  it('the last day is the local day of the end; a grant ending at local midnight covers the day before', () => {
    expect(pilotLastDayOf(ENDS)).toBe('2027-01-28');
    expect(pilotLastDayOf(new Date('2027-01-28T22:00:00Z'))).toBe('2027-01-28'); // 29 Jan 00:00
    // A UTC server would say 28 Jan for 29 Jan 00:30 local; the pilot's day is Jerusalem's.
    expect(pilotLastDayOf(new Date('2027-01-28T22:30:00Z'))).toBe('2027-01-29');
  });

  it('the grace ends at 23:59:59 local, 7 days after the last day', () => {
    expect(PILOT_GRACE_DAYS).toBe(7);
    expect(pilotGraceEndsAtOf(ENDS)).toEqual(new Date('2027-02-04T21:59:59Z')); // 4 Feb 23:59:59
    expect(pilotGraceEndsAtOf(new Date('2027-01-28T22:00:00Z'))).toEqual(new Date('2027-02-04T21:59:59Z'));
  });

  it('across the DST change the grace still ends at 23:59:59 local (now +03)', () => {
    expect(pilotGraceEndsAtOf(new Date('2027-03-25T21:59:59Z'))).toEqual(new Date('2027-04-01T20:59:59Z')); // 1 Apr 23:59:59 +03
  });

  it('inPilotGrace: from the end (inclusive) to the grace end (exclusive)', () => {
    expect(inPilotGrace(ENDS, new Date(ENDS.getTime() - 1))).toBe(false);
    expect(inPilotGrace(ENDS, ENDS)).toBe(true);
    expect(inPilotGrace(ENDS, new Date('2027-02-04T21:59:58Z'))).toBe(true);
    expect(inPilotGrace(ENDS, new Date('2027-02-04T21:59:59Z'))).toBe(false);
  });
});

describe('pilotStageOf (plan T4), each boundary in Asia/Jerusalem time', () => {
  it.each([
    ['2026-12-28T21:59:59Z', null, '28 Dec 23:59:59: 31 days left'],
    ['2026-12-28T22:00:00Z', 'd30', '29 Dec 00:00 (still 28 Dec in UTC): 30 days left'],
    ['2027-01-13T21:59:59Z', 'd30', '13 Jan: 15 days left'],
    ['2027-01-13T22:00:00Z', 'd14', '14 Jan: 14 days left'],
    ['2027-01-20T21:59:59Z', 'd14', '20 Jan: 8 days left'],
    ['2027-01-20T22:00:00Z', 'd7', '21 Jan: 7 days left'],
    ['2027-01-26T21:59:59Z', 'd7', '26 Jan: 2 days left'],
    ['2027-01-26T22:00:00Z', 'd1', '27 Jan: 1 day left'],
    ['2027-01-27T21:59:59Z', 'd1', '27 Jan 23:59:59'],
    ['2027-01-27T22:00:00Z', 'end', '28 Jan 00:00: the last day'],
    ['2027-01-28T21:59:58Z', 'end', 'one second before the end'],
    ['2027-01-28T21:59:59Z', 'grace', 'the end instant: the grace starts'],
    ['2027-01-29T10:00:00Z', 'grace', '29 Jan: grace day 1'],
    ['2027-02-04T21:59:58Z', 'grace', '4 Feb 23:59:58: grace day 7'],
    ['2027-02-04T21:59:59Z', 'grace_over', 'the grace end'],
    ['2027-03-06T21:59:59Z', 'grace_over', '30 days after the grace end'],
    ['2027-03-06T22:00:00Z', null, 'past 30 days after the grace'],
  ] as Array<[string, string | null, string]>)('%s → %s (%s)', (now, expected) => {
    expect(stage(now)).toBe(expected);
  });

  it('a DST edge: d1 and end on the night the clocks go forward (26 Mar 2027)', () => {
    const endsAt = new Date('2027-03-26T20:59:59Z'); // 26 Mar 23:59:59 +03
    expect(stage('2027-03-25T21:59:59Z', CREATED, endsAt)).toBe('d1'); // 25 Mar 23:59:59 +02
    expect(stage('2027-03-25T22:00:00Z', CREATED, endsAt)).toBe('end'); // 26 Mar 00:00 +02
    expect(stage('2027-03-26T20:59:59Z', CREATED, endsAt)).toBe('grace');
    expect(stage('2027-04-02T20:59:58Z', CREATED, endsAt)).toBe('grace'); // 2 Apr 23:59:58 +03
    expect(stage('2027-04-02T20:59:59Z', CREATED, endsAt)).toBe('grace_over');
  });

  it('a short extension never reaches a stage longer than the days it had (no "30 days left" for a 10-day grant)', () => {
    const created = new Date('2027-01-18T10:00:00Z'); // 18 Jan: 10 days to the last day
    expect(stage('2027-01-18T10:00:00Z', created)).toBeNull(); // 10 left: the d14 window, skipped
    expect(stage('2027-01-20T10:00:00Z', created)).toBeNull(); // 8 left
    expect(stage('2027-01-21T10:00:00Z', created)).toBe('d7');
    expect(stage('2027-01-27T10:00:00Z', created)).toBe('d1');
    expect(stage('2027-01-28T10:00:00Z', created)).toBe('end');
  });

  it('a stage exactly as long as the grant had is reached (a 14-day grant says d14 on its first day)', () => {
    const created = new Date('2027-01-14T08:00:00Z'); // 14 Jan: 14 days
    expect(stage('2027-01-14T08:00:00Z', created)).toBe('d14');
  });

  it('a grant created on its last day goes straight to end; one created with a day left skips d7', () => {
    expect(stage('2027-01-28T08:00:00Z', new Date('2027-01-28T08:00:00Z'))).toBe('end');
    expect(stage('2027-01-27T08:00:00Z', new Date('2027-01-27T08:00:00Z'))).toBe('d1');
  });
});
