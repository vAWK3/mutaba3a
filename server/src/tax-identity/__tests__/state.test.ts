import { describe, expect, it } from 'vitest';
import type { TaxIdentityState } from '../records.js';
import { taxIdentityStateOf } from '../service.js';

/** MUT-1406 follow-up (planner, 2026-12-08): ANSWERED needs the business type and, for a licensed or exempt dealer, the income-tax track. */
const AT = new Date('2026-12-08T09:00:00Z');
const state = (over: Partial<TaxIdentityState>): TaxIdentityState => ({ answeredAt: null, laterAt: null, businessType: null, incomeTaxTrack: null, ...over });

describe('taxIdentityStateOf', () => {
  it('no row, or no business type: MISSING; Later chosen: LATER', () => {
    expect(taxIdentityStateOf(undefined)).toBe('MISSING');
    expect(taxIdentityStateOf(state({}))).toBe('MISSING');
    expect(taxIdentityStateOf(state({ laterAt: AT }))).toBe('LATER');
  });

  it('a licensed or exempt dealer without a track is not answered (a backfilled row gets the prompt)', () => {
    for (const businessType of ['LICENSED', 'EXEMPT'] as const) {
      expect(taxIdentityStateOf(state({ businessType, answeredAt: AT }))).toBe('MISSING');
      expect(taxIdentityStateOf(state({ businessType, answeredAt: AT, laterAt: AT }))).toBe('LATER');
      expect(taxIdentityStateOf(state({ businessType, incomeTaxTrack: 'SMALL_BUSINESS', answeredAt: AT }))).toBe('ANSWERED');
      expect(taxIdentityStateOf(state({ businessType, incomeTaxTrack: 'REGULAR', laterAt: AT }))).toBe('ANSWERED');
    }
  });

  it('a company, partnership or nonprofit is answered by its type alone', () => {
    expect(taxIdentityStateOf(state({ businessType: 'COMPANY', incomeTaxTrack: 'COMPANY' }))).toBe('ANSWERED');
    expect(taxIdentityStateOf(state({ businessType: 'PARTNERSHIP' }))).toBe('ANSWERED');
    expect(taxIdentityStateOf(state({ businessType: 'NONPROFIT' }))).toBe('ANSWERED');
  });
});
