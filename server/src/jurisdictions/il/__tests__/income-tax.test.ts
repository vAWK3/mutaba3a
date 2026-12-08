import { describe, expect, it } from 'vitest';
import { IL_PACK } from '../index.js';
import { SMALL_BUSINESS_STEPS, smallBusinessOn } from '../income-tax.js';

/** MUT-1406 (planner, 2026-12-08): the small-business income-tax track (בעל עסק זעיר) as a dated table, so no client hard-codes ₪122,833 or 70%. */
describe('il.incomeTax.smallBusiness', () => {
  it('from 2026-01-01: a cap of 12,283,300 agorot (₪122,833) in ILS, 70% of turnover taxed', () => {
    expect(smallBusinessOn('2026-01-01')).toEqual({ capMinor: 12_283_300, currency: 'ILS', taxableShare: 0.7 });
    expect(smallBusinessOn('2026-12-08')).toEqual({ capMinor: 12_283_300, currency: 'ILS', taxableShare: 0.7 });
  });

  it('before the first step there is no rule', () => {
    expect(smallBusinessOn('2025-12-31')).toBeNull();
  });

  it('the pack answers it and lists it as a dated table, steps ascending', () => {
    expect(IL_PACK.incomeTax?.smallBusinessOn('2026-06-01')).toEqual({ capMinor: 12_283_300, currency: 'ILS', taxableShare: 0.7 });
    expect(IL_PACK.datedTables.find((t) => t.name === 'incomeTax.smallBusiness')?.starts).toEqual(SMALL_BUSINESS_STEPS.map((s) => s.from));
  });
});
