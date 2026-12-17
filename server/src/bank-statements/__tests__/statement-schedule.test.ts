import { describe, expect, it } from 'vitest';
import { DEFAULT_DAY, LATE_AFTER_DAYS, learnedDayOf, statementScheduleOf, type ScheduleInput, type ScheduleRead } from '../statement-schedule.js';

/** MUT-2088 (ADR-640): the expected statement day and state of one payment account. Pure: no store, no clock. */
const TZ = 'Asia/Jerusalem';
let seq = 0;
/** A read uploaded at local noon on `uploaded` (YYYY-MM-DD). */
function read(status: ScheduleRead['status'], uploaded: string, periodTo: string | null = null): ScheduleRead {
  seq += 1;
  return { id: `r${seq}`, status, createdAt: new Date(`${uploaded}T09:00:00Z`), periodTo };
}
const confirmed = (uploaded: string, periodTo: string | null = null) => read('CONFIRMED', uploaded, periodTo);
function run(today: string, reads: ScheduleRead[], statementDay: number | null = null, timezone = TZ) {
  const input: ScheduleInput = { today, timezone, account: { statementDay }, reads };
  return statementScheduleOf(input);
}

describe('learnedDayOf: the median on a 28-day ring', () => {
  it.each([
    [[30, 1, 2], 1],
    [[3, 5], 5],
    [[28, 1], 1],
    [[1, 15], 15],
    [[7], 7],
    [[10, 10, 10], 10],
    [[29, 31], 28],
    [[26, 27, 28, 1, 2, 3], 1],
  ])('%j -> %i', (days, expected) => {
    expect(learnedDayOf(days)).toBe(expected);
  });
});

describe('the expected day', () => {
  it('no statements: day 1, DEFAULT', () => {
    expect(run('2026-12-17', [])).toMatchObject({ expectedDay: DEFAULT_DAY, source: 'DEFAULT' });
  });
  it('one confirmed statement: still day 1', () => {
    expect(run('2026-12-17', [confirmed('2026-11-20')])).toMatchObject({ expectedDay: 1, source: 'DEFAULT' });
  });
  it('two confirmed statements uploaded in the same month: still day 1 (Basel, 2026-12-17)', () => {
    expect(run('2026-12-17', [confirmed('2026-11-10'), confirmed('2026-11-12')])).toMatchObject({ expectedDay: 1, source: 'DEFAULT' });
  });
  it('confirmed statements uploaded in two different months: the learned day', () => {
    expect(run('2026-12-17', [confirmed('2026-10-12'), confirmed('2026-11-14')])).toMatchObject({ expectedDay: 14, source: 'LEARNED' });
  });
  it('three uploads in one evening count once: the regular months decide (first upload of each month)', () => {
    const reads = ['2026-09-10', '2026-10-10', '2026-11-10', '2026-12-16', '2026-12-16', '2026-12-16'].map((d) => confirmed(d));
    expect(run('2026-12-17', reads)).toMatchObject({ expectedDay: 10, source: 'LEARNED' });
  });
  it('only confirmed reads teach; one waiting to be confirmed does not', () => {
    expect(run('2026-12-17', [confirmed('2026-10-12'), read('REVIEW', '2026-11-20')])).toMatchObject({ expectedDay: 1, source: 'DEFAULT' });
  });
  it('the newest six teach', () => {
    const old = [confirmed('2026-01-02'), confirmed('2026-02-02')];
    const recent = ['2026-05-20', '2026-06-20', '2026-07-20', '2026-08-20', '2026-09-20', '2026-10-20'].map((d) => confirmed(d));
    expect(run('2026-12-17', [...old, ...recent])).toMatchObject({ expectedDay: 20, source: 'LEARNED' });
  });
  it('uploads around a month end land on the ring, not the middle', () => {
    expect(run('2026-12-17', [confirmed('2026-09-30'), confirmed('2026-11-01'), confirmed('2026-11-02')])).toMatchObject({ expectedDay: 1, source: 'LEARNED' });
  });
  it('a chosen day wins and stays after more uploads', () => {
    const reads = [confirmed('2026-10-12'), confirmed('2026-11-14'), confirmed('2026-12-02')];
    expect(run('2026-12-17', reads, 9)).toMatchObject({ expectedDay: 9, source: 'CHOSEN' });
  });
  it('the day an upload happened is read in the profile’s zone', () => {
    // 2026-11-30 22:30 UTC is already 1 December in Jerusalem (UTC+2).
    const late = { id: 'x', status: 'CONFIRMED' as const, createdAt: new Date('2026-11-30T22:30:00Z'), periodTo: null };
    const other = confirmed('2026-10-15');
    expect(run('2026-12-17', [late, other])).toMatchObject({ expectedDay: 15, source: 'LEARNED' });
    // The same instant is still 30 November in Los Angeles: day 30 counts as 28 on the ring.
    expect(run('2026-12-17', [late, other], null, 'America/Los_Angeles')).toMatchObject({ expectedDay: 28, source: 'LEARNED' });
  });
});

describe('the state', () => {
  it('an account that never had a statement is DUE, never late, however long ago the day passed', () => {
    expect(run('2026-12-17', [])).toMatchObject({ state: 'DUE', lastAddedOn: null, readId: null });
    expect(run('2026-12-17', [], 3)).toMatchObject({ state: 'DUE' });
  });
  it('DUE with no statement ever: the next day when the last one has passed, today when it is today', () => {
    expect(run('2026-12-17', [])).toMatchObject({ dueOn: '2027-01-01' });
    expect(run('2026-12-01', [])).toMatchObject({ dueOn: '2026-12-01' });
  });
  it('an account left alone for more than 13 months stops being late', () => {
    expect(run('2026-12-17', [confirmed('2025-09-10')], 5)).toMatchObject({ state: 'DUE' });
  });
  it(`the expected day itself and up to day ${LATE_AFTER_DAYS} after it is DUE`, () => {
    const reads = [confirmed('2026-10-14')];
    expect(run('2026-12-05', reads, 5)).toMatchObject({ state: 'DUE', dueOn: '2026-12-05' });
    expect(run('2026-12-10', reads, 5)).toMatchObject({ state: 'DUE', dueOn: '2026-12-05' });
  });
  it('day 6 after the expected day is LATE', () => {
    expect(run('2026-12-11', [confirmed('2026-10-14')], 5)).toMatchObject({ state: 'LATE', dueOn: '2026-12-05' });
  });
  it('a statement for the month turns it ADDED, due next month', () => {
    const out = run('2026-12-17', [confirmed('2026-10-14'), confirmed('2026-12-03', '2026-11-30')], 1);
    expect(out).toMatchObject({ state: 'ADDED', dueOn: '2027-01-01', lastAddedOn: '2026-12-03' });
  });
  it('a statement uploaded late (day after the grace) still answers that month', () => {
    const out = run('2026-12-20', [confirmed('2026-10-14'), confirmed('2026-12-18', '2026-11-30')], 1);
    expect(out.state).toBe('ADDED');
  });
  it('an upload waiting to be confirmed is TO_CONFIRM with its read, never late', () => {
    const waiting = read('DONE', '2026-12-12', '2026-11-30');
    const out = run('2026-12-17', [confirmed('2026-10-14'), waiting], 1);
    expect(out).toMatchObject({ state: 'TO_CONFIRM', readId: waiting.id, dueOn: '2026-12-01' });
  });
  it('the newest waiting read is the one named', () => {
    const a = read('REVIEW', '2026-12-05', '2026-11-30');
    const b = read('DONE', '2026-12-09', '2026-11-30');
    expect(run('2026-12-17', [a, b], 1).readId).toBe(b.id);
  });
  it('an early upload (within 7 days before the day) answers the coming month', () => {
    const out = run('2026-12-28', [confirmed('2026-10-14'), confirmed('2026-12-26', '2026-12-25')], 1);
    expect(out).toMatchObject({ state: 'ADDED', dueOn: '2027-02-01' });
  });
  it('a half-month upload does not skip a month', () => {
    // Uploaded on the 16th covering to the 15th: it answers 1 December and is 16 days short of 1 January's early window.
    const out = run('2026-12-17', [confirmed('2026-10-14'), confirmed('2026-12-16', '2026-12-15')], 1);
    expect(out).toMatchObject({ state: 'ADDED', dueOn: '2027-01-01' });
  });
  it('an old statement uploaded as a catch-up answers its own month, not the current one', () => {
    const out = run('2026-12-20', [confirmed('2026-10-14'), confirmed('2026-12-19', '2026-09-30')], 1);
    // uploaded 19 Dec but covers only to 30 Sep: 81 days back, beyond 45, and before 1 Nov.
    expect(out.state).toBe('LATE');
  });
  it('a read with no period dates counts as covering its upload day', () => {
    expect(run('2026-12-17', [confirmed('2026-12-03')], 1).state).toBe('ADDED');
  });
  it('month ends: day 28 is safe in February', () => {
    expect(run('2027-03-01', [confirmed('2027-01-28')], 28)).toMatchObject({ state: 'DUE', dueOn: '2027-02-28' });
  });
  it('year end: a December day answered in January', () => {
    const out = run('2027-01-03', [confirmed('2026-10-20'), confirmed('2027-01-02', '2026-12-31')], 1);
    expect(out).toMatchObject({ state: 'ADDED', dueOn: '2027-02-01' });
  });
  it('a day changed mid-cycle takes effect at once', () => {
    const reads = [confirmed('2026-10-12'), confirmed('2026-11-12')];
    expect(run('2026-12-17', reads, null)).toMatchObject({ expectedDay: 12, state: 'DUE', dueOn: '2026-12-12' });
    expect(run('2026-12-17', reads, 25)).toMatchObject({ expectedDay: 25, source: 'CHOSEN', dueOn: '2026-12-25' });
  });
});
