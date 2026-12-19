import { describe, expect, it } from 'vitest';
import { receivedAfterWithholding, withheldMinorOf, withholdingPercent } from '../withholding';

describe('withholding (MUT-1322)', () => {
  it('the chosen percent, or a typed one above 0 and below 100', () => {
    expect(withholdingPercent('NONE', '')).toBeNull();
    expect(withholdingPercent('5', '')).toBe('5');
    expect(withholdingPercent('10', '')).toBe('10');
    expect(withholdingPercent('OTHER', '7,5')).toBe('7.5');
    expect(withholdingPercent('OTHER', '2.25')).toBe('2.25');
    for (const typed of ['', '0', '100', '5.555', 'abc']) expect(withholdingPercent('OTHER', typed)).toBe('invalid');
  });

  it('withheld is half up of the amount, as the server computes it', () => {
    expect(withheldMinorOf(1_000_000, '5')).toBe(50_000);
    expect(withheldMinorOf(333, '7.5')).toBe(25);
    expect(withheldMinorOf(100, '2.25')).toBe(2);
  });

  it('what comes in: 10,000 at 5% is 9,500; nothing when no percent', () => {
    expect(receivedAfterWithholding(1_000_000, '5', 'ILS')).toBe('9500.00');
    expect(receivedAfterWithholding(1_000_000, null, 'ILS')).toBeNull();
    expect(receivedAfterWithholding(null, '5', 'ILS')).toBeNull();
  });
});
