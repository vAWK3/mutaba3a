import { beforeEach, describe, expect, it, vi } from 'vitest';

const trackPortal = vi.fn();
vi.mock('../portalAnalytics', () => ({ trackPortal: (...args: unknown[]) => trackPortal(...args) }));

import { trackAllocationChecked, trackAllocationFilled } from '../allocationAnalytics';

/** MUT-574 (contract 2.163.0): closed lists only; never the number, a VAT number, a name or an amount. */
beforeEach(() => trackPortal.mockReset());

describe('allocation analytics', () => {
  it('sends the result, entry, trigger and which fields differed, nothing else', () => {
    trackAllocationChecked({ status: 'mismatch', reason: null, mismatches: [{ field: 'amount', expected: '700000', reported: '708000' }] }, { entry: 'more', trigger: 'scan' });
    expect(trackPortal).toHaveBeenCalledWith('allocation_number_checked', { result: 'mismatch', entry: 'more', trigger: 'scan', mismatch_issuer: false, mismatch_gross: true, mismatch_vat: false, mismatch_date: false });
    const props = JSON.stringify(trackPortal.mock.calls[0]);
    expect(props).not.toContain('700000');
    expect(props).not.toContain('708000');
  });

  it('adds the reason only for couldnt_check', () => {
    trackAllocationChecked({ status: 'couldnt_check', reason: 'unknown', mismatches: [] }, { entry: 'expense', trigger: 'typed' });
    expect(trackPortal.mock.calls[0]![1]).toMatchObject({ result: 'couldnt_check', reason: 'unknown' });
    trackPortal.mockReset();
    trackAllocationChecked({ status: 'checked', reason: null, mismatches: [] }, { entry: 'review', trigger: 'approve' });
    expect(trackPortal.mock.calls[0]![1]).not.toHaveProperty('reason');
  });

  it('counts a fill with whether the read differed', () => {
    trackAllocationFilled({ entry: 'more', readDiffered: true });
    expect(trackPortal).toHaveBeenCalledWith('allocation_number_filled', { entry: 'more', read_differed: true });
  });
});
