import { describe, expect, it } from 'vitest';
import { isValidPhone } from '../phone';

describe('isValidPhone', () => {
  it('accepts a leading plus, digits, spaces, dashes and parentheses with 6 to 20 digits', () => {
    expect(isValidPhone('+972 50 123 4567')).toBe(true);
    expect(isValidPhone('(02) 123-4567')).toBe(true);
    expect(isValidPhone('  0501234567  ')).toBe(true);
  });
  it('refuses letters, a plus in the middle, and too few or too many digits', () => {
    expect(isValidPhone('call me')).toBe(false);
    expect(isValidPhone('050+1234567')).toBe(false);
    expect(isValidPhone('12345')).toBe(false);
    expect(isValidPhone('1'.repeat(21))).toBe(false);
    expect(isValidPhone('')).toBe(false);
  });
});
