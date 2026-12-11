import { describe, it, expect } from 'vitest';
import { addDays, addMonths, addMonthsToMonth, clampDay, endOfWeek, inRange, isRealDay, isRealMonth, monthGrid, parseTypedDay, parseTypedMonth, startOfWeek } from '../dateGrid';

describe('dateGrid (MUT-588)', () => {
  it('knows real days and months', () => {
    expect(isRealDay('2026-02-28')).toBe(true);
    expect(isRealDay('2026-02-30')).toBe(false);
    expect(isRealDay('2024-02-29')).toBe(true);
    expect(isRealDay('2026-2-3')).toBe(false);
    expect(isRealMonth('2026-12')).toBe(true);
    expect(isRealMonth('2026-13')).toBe(false);
  });

  it('adds days and months without a time zone moving them, holding a short month\'s end', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-01-15', -2)).toBe('2025-11-15');
    expect(addMonthsToMonth('2026-12', 1)).toBe('2027-01');
  });

  it('starts the week on the chosen day: Saturday for Arabic, Sunday otherwise', () => {
    // 2026-11-24 is a Tuesday
    expect(startOfWeek('2026-11-24', 0)).toBe('2026-11-22');
    expect(startOfWeek('2026-11-24', 6)).toBe('2026-11-21');
    expect(endOfWeek('2026-11-24', 6)).toBe('2026-11-27');
    expect(startOfWeek('2026-11-21', 6)).toBe('2026-11-21');
  });

  it('lays a month out in whole weeks of seven', () => {
    const sunday = monthGrid('2026-11', 0);
    expect(sunday.every((row) => row.length === 7)).toBe(true);
    expect(sunday[0][0]).toBe('2026-11-01'); // 1 Nov 2026 is a Sunday
    expect(sunday.at(-1)!.at(-1)).toBe('2026-12-05');
    const saturday = monthGrid('2026-11', 6);
    expect(saturday[0][0]).toBe('2026-10-31');
    expect(saturday[0][1]).toBe('2026-11-01');
  });

  it('clamps and range-checks against min and max', () => {
    expect(clampDay('2026-01-01', '2026-02-01', '2026-03-01')).toBe('2026-02-01');
    expect(clampDay('2026-05-01', '2026-02-01', '2026-03-01')).toBe('2026-03-01');
    expect(clampDay('2026-02-10', undefined, undefined)).toBe('2026-02-10');
    expect(inRange('2026-02-10', '2026-02-01', '2026-02-28')).toBe(true);
    expect(inRange('2026-03-01', '2026-02-01', '2026-02-28')).toBe(false);
  });

  it('reads typed days: ISO, d/m/y with / . -, Arabic-Indic digits; nothing else', () => {
    expect(parseTypedDay('2026-11-24')).toBe('2026-11-24');
    expect(parseTypedDay('24/11/2026')).toBe('2026-11-24');
    expect(parseTypedDay('4.1.2026')).toBe('2026-01-04');
    expect(parseTypedDay('٢٤/١١/٢٠٢٦')).toBe('2026-11-24');
    expect(parseTypedDay('31/02/2026')).toBeNull();
    expect(parseTypedDay('soon')).toBeNull();
    expect(parseTypedDay('')).toBeNull();
  });

  it('reads typed months', () => {
    expect(parseTypedMonth('2026-11')).toBe('2026-11');
    expect(parseTypedMonth('11/2026')).toBe('2026-11');
    expect(parseTypedMonth('13/2026')).toBeNull();
  });
});
