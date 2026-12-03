import { describe, expect, it } from 'vitest';
import { hasNextWindow, lastCompleteWindow, stepWindow, windowOfPeriod } from '../vatSummaryRules';

/** MUT-313 (ux §3.5, U7): whole calendar periods of the profile's VAT kind, the last complete one first. */
describe('vat summary windows', () => {
  it('starts on the last complete period of each kind', () => {
    expect(lastCompleteWindow('MONTHLY', '2026-11-29')).toEqual({ from: '2026-10-01', to: '2026-10-31', kind: 'MONTHLY' });
    expect(lastCompleteWindow('BIMONTHLY', '2026-11-29')).toEqual({ from: '2026-09-01', to: '2026-10-31', kind: 'BIMONTHLY' });
    expect(lastCompleteWindow('YEARLY', '2026-11-29')).toEqual({ from: '2025-01-01', to: '2025-12-31', kind: 'YEARLY' });
    expect(lastCompleteWindow('MONTHLY', '2026-01-03')).toEqual({ from: '2025-12-01', to: '2025-12-31', kind: 'MONTHLY' });
  });

  it('steps by the kind, across a year and into February', () => {
    const w = { from: '2026-01-01', to: '2026-02-28', kind: 'BIMONTHLY' as const };
    expect(stepWindow(w, -1)).toEqual({ from: '2025-11-01', to: '2025-12-31', kind: 'BIMONTHLY' });
    expect(stepWindow(w, 1)).toEqual({ from: '2026-03-01', to: '2026-04-30', kind: 'BIMONTHLY' });
    expect(stepWindow({ from: '2028-02-01', to: '2028-02-29', kind: 'MONTHLY' }, 1).from).toBe('2028-03-01');
  });

  it('offers next only up to the period that holds today, and takes the announced period as is', () => {
    expect(hasNextWindow({ from: '2026-09-01', to: '2026-10-31', kind: 'BIMONTHLY' }, '2026-11-29')).toBe(true);
    expect(hasNextWindow({ from: '2026-11-01', to: '2026-12-31', kind: 'BIMONTHLY' }, '2026-11-29')).toBe(false);
    expect(windowOfPeriod({ kind: 'MONTHLY', startDate: '2026-10-01', endDate: '2026-10-31' })).toEqual({ from: '2026-10-01', to: '2026-10-31', kind: 'MONTHLY' });
    expect(windowOfPeriod(null)).toBeNull();
  });
});
