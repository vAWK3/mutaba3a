import { describe, it, expect } from 'vitest';
import {
  editDay,
  gridYears,
  monthBack,
  monthEnd,
  monthOffered,
  periodProblem,
  rangeOf,
  selectAll,
  selectMonth,
  selectMonths,
  selectionFromCard,
  selectYear,
  tapMonth,
  telemetryPeriod,
} from '../statementPeriod';

// MUT-803: the Statement drawer's period rules (month, run of months across years, this year, all, exact days).
const TODAY = '2026-12-02';

describe('months', () => {
  it('a past month is its first to its last day; the current month runs to today', () => {
    expect(rangeOf(selectMonth('2026-10', TODAY))).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(rangeOf(selectMonth('2026-02', TODAY))).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(rangeOf(selectMonth('2028-02', '2028-12-02'))).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthEnd('2026-12', TODAY)).toBe(TODAY);
  });

  it('months after the current one are not offered', () => {
    expect(monthOffered('2026-12', TODAY)).toBe(true);
    expect(monthOffered('2027-01', TODAY)).toBe(false);
    expect(monthOffered('2025-12', TODAY)).toBe(true);
  });

  it('the grid goes back ten years and not past this year', () => {
    expect(gridYears(TODAY)).toEqual({ min: 2016, max: 2026 });
  });

  it('counts months back across a year boundary', () => {
    expect(monthBack('2026-01', 2)).toBe('2025-11');
    expect(monthBack('2026-12', 0)).toBe('2026-12');
  });
});

describe('range taps (AC3)', () => {
  it('Range on: the first tap starts, the second extends, in either order and across years', () => {
    const first = tapMonth(selectAll(TODAY), '2025-10', TODAY, true);
    expect(first.anchor).toBe('2025-10');
    expect(rangeOf(first)).toEqual({ from: '2025-10-01', to: '2025-10-31' });
    const second = tapMonth(first, '2026-03', TODAY, true);
    expect(rangeOf(second)).toEqual({ from: '2025-10-01', to: '2026-03-31' });
    expect(second.anchor).toBeNull();
    // a second tap before the first orders itself
    expect(rangeOf(tapMonth(tapMonth(selectAll(TODAY), '2026-03', TODAY, true), '2025-10', TODAY, true))).toEqual({ from: '2025-10-01', to: '2026-03-31' });
  });

  it('a third tap starts a new range', () => {
    const done = selectMonths('2025-10', '2026-03', TODAY);
    expect(tapMonth(done, '2026-05', TODAY, true).anchor).toBe('2026-05');
  });

  it('Range off: one tap is that month', () => {
    expect(rangeOf(tapMonth(selectYear(TODAY), '2026-09', TODAY, false))).toEqual({ from: '2026-09-01', to: '2026-09-30' });
  });

  it('a range ending this month stops at today', () => {
    expect(rangeOf(selectMonths('2026-10', '2026-12', TODAY))).toEqual({ from: '2026-10-01', to: TODAY });
  });
});

describe('the card’s Period maps onto the control (AC1)', () => {
  it.each([
    ['all', {}],
    ['month', { from: '2026-12-01', to: TODAY }],
    ['quarter', { from: '2026-10-01', to: TODAY }],
    ['year', { from: '2026-01-01', to: TODAY }],
  ] as const)('%s', (period, range) => {
    expect(rangeOf(selectionFromCard(period, TODAY))).toEqual(range);
  });

  it('a quarter in January reaches into the year before', () => {
    expect(rangeOf(selectionFromCard('quarter', '2026-01-15'))).toEqual({ from: '2025-11-01', to: '2026-01-15' });
  });
});

describe('From and To days (AC4)', () => {
  it('editing sets a day-precise range in any year', () => {
    let selection = selectMonth('2026-10', TODAY);
    selection = editDay(selection, 'from', '2024-02-10', TODAY);
    expect(selection.mode).toBe('custom');
    expect(rangeOf(selection)).toEqual({ from: '2024-02-10', to: '2026-10-31' });
  });

  it('a future To is capped at today', () => {
    expect(editDay(selectMonth('2026-10', TODAY), 'to', '2027-03-01', TODAY).to).toBe(TODAY);
  });

  it('From after To is reversed: no range, and it says so', () => {
    const selection = editDay(selectMonth('2026-10', TODAY), 'from', '2026-11-05', TODAY);
    expect(periodProblem(selection)).toBe('reversed');
    expect(rangeOf(selection)).toEqual({});
  });

  it('one day both ends is valid; an empty field only keeps Download off', () => {
    expect(periodProblem({ ...selectAll(TODAY), mode: 'custom', from: '2026-10-05', to: '2026-10-05' })).toBeNull();
    expect(periodProblem(editDay(selectMonth('2026-10', TODAY), 'to', '', TODAY))).toBe('incomplete');
  });

  it('a lone From runs to today', () => {
    expect(rangeOf(editDay(selectAll(TODAY), 'from', '2026-05-01', TODAY))).toEqual({ from: '2026-05-01', to: TODAY });
  });

  it('a day that does not exist is incomplete', () => {
    expect(periodProblem(editDay(selectMonth('2026-10', TODAY), 'from', '2026-02-31', TODAY))).toBe('incomplete');
  });
});

describe('telemetry period (AC10)', () => {
  it('names the choice', () => {
    expect(telemetryPeriod(selectAll(TODAY))).toBe('all');
    expect(telemetryPeriod(selectYear(TODAY))).toBe('year');
    expect(telemetryPeriod(selectMonth('2026-10', TODAY))).toBe('month');
    expect(telemetryPeriod(selectMonths('2025-10', '2026-03', TODAY))).toBe('months');
    expect(telemetryPeriod(editDay(selectAll(TODAY), 'from', '2026-05-01', TODAY))).toBe('custom');
  });
});
