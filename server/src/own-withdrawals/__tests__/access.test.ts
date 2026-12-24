import { describe, expect, it } from 'vitest';
import { BUSINESS_TYPES } from '../../tax-identity/business-type.js';
import { soleTraderRefusal } from '../access.js';

describe('who pays themselves (MUT-2452: sole traders only)', () => {
  it('every business type has its answer', () => {
    expect(Object.fromEntries(BUSINESS_TYPES.map((t) => [t, soleTraderRefusal(t)]))).toEqual({ LICENSED: null, EXEMPT: null, COMPANY: 'NOT_SOLE_TRADER', PARTNERSHIP: 'NOT_SOLE_TRADER', NONPROFIT: 'NOT_SOLE_TRADER' });
  });
  it('no type yet is its own reason, so the app can ask', () => expect(soleTraderRefusal(null)).toBe('BUSINESS_TYPE_MISSING'));
});
