import { describe, expect, it } from 'vitest';
import { latestEndedVatPeriod } from '../../jurisdictions/il/vat-periods.js';
import { currentPeriod, recordsDueDate } from '../periods.js';

/** MUT-603 (ADR-382): the current period and the owner's due date, as pure functions of the profile's day. */
describe('currentPeriod', () => {
  it('monthly: the month of today', () => {
    expect(currentPeriod('MONTHLY', '2026-11-15', latestEndedVatPeriod)).toMatchObject({ key: '2026-M11', startDate: '2026-11-01', endDate: '2026-11-30' });
    expect(currentPeriod('MONTHLY', '2026-12-31', latestEndedVatPeriod)).toMatchObject({ key: '2026-M12' });
  });

  it('bimonthly: Jan–Feb, Mar–Apr …, whichever month of the pair today is in', () => {
    expect(currentPeriod('BIMONTHLY', '2026-01-01', latestEndedVatPeriod)).toMatchObject({ key: '2026-B1', firstMonth: 1, lastMonth: 2 });
    expect(currentPeriod('BIMONTHLY', '2026-02-28', latestEndedVatPeriod)).toMatchObject({ key: '2026-B1' });
    expect(currentPeriod('BIMONTHLY', '2026-11-03', latestEndedVatPeriod)).toMatchObject({ key: '2026-B6', firstMonth: 11, lastMonth: 12 });
  });

  it('yearly: the calendar year', () => {
    expect(currentPeriod('YEARLY', '2026-06-10', latestEndedVatPeriod)).toMatchObject({ key: '2026-Y', startDate: '2026-01-01', endDate: '2026-12-31' });
  });
});

describe('recordsDueDate', () => {
  const m = (key: string) => {
    const p = currentPeriod(key.includes('-B') ? 'BIMONTHLY' : 'MONTHLY', key, latestEndedVatPeriod)!;
    return p;
  };

  it('defaults to the 15th of the month after the period', () => {
    expect(recordsDueDate(m('2026-10-10'), null)).toBe('2026-11-15');
  });

  it('crosses the year: December is due in January', () => {
    expect(recordsDueDate(m('2026-12-05'), 15)).toBe('2027-01-15');
    expect(recordsDueDate(currentPeriod('BIMONTHLY', '2026-12-01', latestEndedVatPeriod)!, 10)).toBe('2027-01-10');
  });

  it('a chosen day up to 28 holds even in February', () => {
    expect(recordsDueDate(m('2027-01-20'), 28)).toBe('2027-02-28');
    expect(recordsDueDate(m('2028-01-20'), 28)).toBe('2028-02-28');
  });

  it('a yearly period has no due date', () => {
    expect(recordsDueDate(currentPeriod('YEARLY', '2026-03-01', latestEndedVatPeriod)!, 15)).toBeNull();
  });
});
