import { describe, expect, it } from 'vitest';
import { dueDateOf, parseAmount, vatOf } from '../calc';

describe('vatOf', () => {
  it('adds 18% to a pre-VAT amount', () => {
    expect(vatOf(100_000, 'ex')).toEqual({ net: 100_000, vat: 18_000, gross: 118_000 });
  });
  it('takes VAT out of a VAT-inclusive amount, with the parts adding up', () => {
    const result = vatOf(118_000, 'inc');
    expect(result).toEqual({ net: 100_000, vat: 18_000, gross: 118_000 });
    const odd = vatOf(100_001, 'inc')!;
    expect(odd.net + odd.vat).toBe(odd.gross);
  });
  it('is zero for zero and null for a bad amount', () => {
    expect(vatOf(0, 'ex')).toEqual({ net: 0, vat: 0, gross: 0 });
    expect(vatOf(-1, 'ex')).toBeNull();
    expect(vatOf(Number.NaN, 'inc')).toBeNull();
  });
});

describe('parseAmount', () => {
  it('reads thousands separators and up to two decimals', () => {
    expect(parseAmount('1,000.50')).toBe(100_050);
    expect(parseAmount(' 1000 ')).toBe(100_000);
  });
  it('refuses text, negatives and a third decimal', () => {
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('1.234')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });
});

describe('dueDateOf', () => {
  it('counts end of month + 30 from the last day of the invoice month (the page example)', () => {
    expect(dueDateOf('2027-03-10', 30, 'eom')).toEqual({ from: '2027-03-31', due: '2027-04-30', weekday: 5 });
  });
  it('counts from the invoice date', () => {
    expect(dueDateOf('2027-03-10', 30, 'invoice')?.due).toBe('2027-04-09');
  });
  it('handles February and a leap year', () => {
    expect(dueDateOf('2027-02-05', 0, 'eom')?.due).toBe('2027-02-28');
    expect(dueDateOf('2028-02-05', 0, 'eom')?.due).toBe('2028-02-29');
  });
  it('crosses the year', () => {
    expect(dueDateOf('2026-12-15', 60, 'eom')?.due).toBe('2027-03-01');
  });
  it('refuses an impossible date and out-of-range days', () => {
    expect(dueDateOf('2027-02-30', 30, 'eom')).toBeNull();
    expect(dueDateOf('nope', 30, 'eom')).toBeNull();
    expect(dueDateOf('2027-03-10', -1, 'eom')).toBeNull();
    expect(dueDateOf('2027-03-10', 400, 'eom')).toBeNull();
    expect(dueDateOf('2027-03-10', 1.5, 'eom')).toBeNull();
  });
});
