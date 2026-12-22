import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { closedMonthOf } from '../closeRules';

describe('month close rules (MUT-312)', () => {
  it('names the month of a PERIOD_CLOSED refusal only', () => {
    expect(closedMonthOf(new ApiError(409, 'PERIOD_CLOSED', 'x', { month: '2026-10', closedThrough: '2026-10' }))).toBe('2026-10');
    expect(closedMonthOf(new ApiError(409, 'CONFLICT', 'x', { reason: 'VERSION_MISMATCH' }))).toBeNull();
    expect(closedMonthOf(new Error('x'))).toBeNull();
  });
});
