import { describe, expect, it } from 'vitest';
import { decimalToMinorString, minorStringToDecimal } from '../minor';

describe('minorStringToDecimal (moved from statementReview, MUT-509)', () => {
  it('places the point by the currency exponent', () => {
    expect(minorStringToDecimal('44550', 'ILS')).toBe('445.50');
    expect(minorStringToDecimal('5', 'USD')).toBe('0.05');
    expect(minorStringToDecimal('1234', 'JOD')).toBe('1.234');
    expect(minorStringToDecimal('0', 'ILS')).toBe('0.00');
  });

  it('strips leading zeros and keeps a sign only when asked and not zero', () => {
    expect(minorStringToDecimal('000120', 'ILS')).toBe('1.20');
    expect(minorStringToDecimal('120', 'ILS', true)).toBe('-1.20');
    expect(minorStringToDecimal('0', 'ILS', true)).toBe('0.00');
    expect(minorStringToDecimal('-120', 'ILS')).toBe('1.20');
  });

  it('never passes a large value through a float', () => {
    expect(minorStringToDecimal('123456789012345678', 'ILS')).toBe('1234567890123456.78');
  });
});

describe('decimalToMinorString', () => {
  it('reads a typed amount as minor units of the currency', () => {
    expect(decimalToMinorString('445.5', 'ILS')).toBe('44550');
    expect(decimalToMinorString('1,200', 'USD')).toBe('120000');
    expect(decimalToMinorString('1.234', 'JOD')).toBe('1234');
    expect(decimalToMinorString('0', 'ILS')).toBe('0');
  });

  it('is null for what is not an amount', () => {
    expect(decimalToMinorString('', 'ILS')).toBeNull();
    expect(decimalToMinorString('abc', 'ILS')).toBeNull();
    expect(decimalToMinorString('1.234', 'ILS')).toBeNull();
    expect(decimalToMinorString('-5', 'ILS')).toBeNull();
  });
});
