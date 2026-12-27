import { describe, expect, it } from 'vitest';
import { afterHoursOf, clockRange, employeesBand, figureColumns, formatMinutes, monthWeeks, sickDaysOfMonth, type HoursItem } from '../hoursRules';
import { figures, hoursItem } from './hoursFixture';

/** MUT-2576 (ADR-780): the month of hours as pure rules. */
const items = (...list: Partial<HoursItem['figures']>[]) => list.map((over, i) => hoursItem(`e${i}`, { figures: figures(over) }));

describe('figureColumns', () => {
  it('keeps days and hours, and leaves out what nobody has a value in', () => {
    expect(figureColumns(items({}, {}))).toEqual(['days', 'hours']);
    expect(figureColumns(items({ sickDays: 2 }, { overtimeMinutes: { band1: 0, band2: 30, rest: 0 } }))).toEqual(['days', 'hours', 'overtime2', 'sick']);
  });

  it('counts "not known" as no value: a column only of zeros and unknowns is left out', () => {
    expect(figureColumns(items({ paidHolidayDays: null, overtimeMinutes: null }, {}))).toEqual(['days', 'hours']);
    expect(figureColumns(items({ paidHolidayDays: null }, { paidHolidayDays: 1 }))).toEqual(['days', 'hours', 'holidays']);
  });

  it('keeps a column whose earlier value is shown', () => {
    const changed = hoursItem('e', { changed: { unpaidLeaveDays: 2 } });
    expect(figureColumns([changed])).toContain('unpaid');
  });
});

describe('formatMinutes', () => {
  it('reads as hours and minutes', () => {
    expect(formatMinutes(10110)).toBe('168:30');
    expect(formatMinutes(5)).toBe('0:05');
    expect(formatMinutes(0)).toBe('0:00');
  });
});

describe('sickDaysOfMonth', () => {
  it('clips a period to the month, and one that goes on to its end', () => {
    expect([...sickDaysOfMonth('2026-11', [{ from: '2026-10-30', to: '2026-11-02', days: 2 }])]).toEqual(['2026-11-01', '2026-11-02']);
    expect([...sickDaysOfMonth('2026-11', [{ from: '2026-11-29', to: null, days: 2 }])]).toEqual(['2026-11-29', '2026-11-30']);
  });
});

describe('monthWeeks', () => {
  it('lays a month out in weeks from Sunday', () => {
    const weeks = monthWeeks('2026-11');
    expect(weeks[0]).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07']);
    expect(weeks.at(-1)).toEqual(['2026-11-29', '2026-11-30', null, null, null, null, null]);
    expect(monthWeeks('2026-12')[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  });
});

describe('clockRange', () => {
  it('keeps the times as sent, whatever the device’s zone, and says when a shift ends the next day', () => {
    expect(clockRange({ start: '2026-11-01T08:02:00+02:00', end: '2026-11-01T16:02:00+02:00', autoClosed: false })).toBe('08:02 – 16:02');
    expect(clockRange({ start: '2026-11-01T22:00:00+02:00', end: '2026-11-02T06:00:00+02:00', autoClosed: false })).toBe('22:00 – 06:00 (+1)');
  });
});

describe('analytics values', () => {
  it('bands the employees', () => {
    expect([1, 2, 10, 11, 50, 51].map(employeesBand)).toEqual(['one', 'up_to_10', 'up_to_10', 'up_to_50', 'up_to_50', 'over_50']);
  });

  it('says what a payslip answers', () => {
    expect(afterHoursOf(undefined)).toBe('none');
    expect(afterHoursOf(hoursItem('e'))).toBe('first');
    expect(afterHoursOf(hoursItem('e', { payslipOutdated: true }))).toBe('changed');
  });
});
