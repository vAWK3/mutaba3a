import { describe, expect, it } from 'vitest';
import { impliedRate, rateFor } from '../fx.js';

const ecb = { publishedOn: '2026-12-10', usd: '1.10000000', ils: '3.96000000' };

describe('the rate a posting uses (MUT-1281)', () => {
  it('crosses the ECB day through the euro, JOD by its peg', () => {
    expect(rateFor({ ecb, boi: null }, 'USD', 'ILS', '2026-12-12')).toEqual({ rate: '3.60000000', source: 'ECB', date: '2026-12-10' });
    expect(rateFor({ ecb, boi: null }, 'EUR', 'ILS', '2026-12-10')?.rate).toBe('3.96000000');
    expect(rateFor({ ecb, boi: null }, 'ILS', 'USD', '2026-12-10')?.rate).toBe('0.27777778');
    expect(rateFor({ ecb, boi: null }, 'JOD', 'USD', '2026-12-10')?.rate).toBe('1.41043724');
  });

  it('takes the newer of the ECB and the Bank of Israel, the Bank for shekels only', () => {
    const boi = { publishedOn: '2026-12-11', rate: '3.61000000' };
    expect(rateFor({ ecb, boi }, 'USD', 'ILS', '2026-12-12')).toEqual({ rate: '3.61000000', source: 'BOI', date: '2026-12-11' });
    expect(rateFor({ ecb, boi: { ...boi, publishedOn: '2026-12-10' } }, 'USD', 'ILS', '2026-12-12')?.source).toBe('ECB');
    expect(rateFor({ ecb, boi }, 'EUR', 'USD', '2026-12-12')?.source).toBe('ECB');
  });

  it('marks an old rate, or one from after the date, stale; none stored is null', () => {
    expect(rateFor({ ecb, boi: null }, 'USD', 'ILS', '2026-12-17')?.source).toBe('ECB');
    expect(rateFor({ ecb, boi: null }, 'USD', 'ILS', '2026-12-18')?.source).toBe('stale');
    expect(rateFor({ ecb, boi: null }, 'USD', 'ILS', '2026-12-01')).toEqual({ rate: '3.60000000', source: 'stale', date: '2026-12-10' });
    expect(rateFor({ ecb: null, boi: null }, 'USD', 'ILS', '2026-12-10')).toBeNull();
  });

  it('reads the rate a fixed home value implies, across exponents', () => {
    expect(impliedRate(3600n, 1000n, 2, 2)).toBe('3.60000000');
    expect(impliedRate(500n, 1000n, 2, 3)).toBe('5.00000000');
  });
});
