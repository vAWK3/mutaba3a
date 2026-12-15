import { describe, expect, it } from 'vitest';
import { profile } from '../../__tests__/harness';
import { specialItems, specialPath, specialSearch } from '../specialItems';

const P = '11111111-1111-4111-8111-111111111111';

/** MUT-1430 (ADR-486), MUT-1661: which rows the ✦ More menu has for a profile; Reports is first for everyone. The menu is never a page. */
describe('specialItems', () => {
  it('gives a business profile Reports, Currency exchange, Allocation number and Groups, in that order', () => {
    expect(specialItems(profile()).map((item) => item.id)).toEqual(['reports', 'exchange', 'allocation', 'groups']);
  });

  it('gives a personal profile no Allocation number row (MUT-574)', () => {
    expect(specialItems(profile({ type: 'PERSONAL' })).map((item) => item.id)).toEqual(['reports', 'exchange', 'groups']);
  });

  it('gives an owner and a bookkeeper both rows', () => {
    for (const role of ['OWNER', 'BOOKKEEPER'] as const) expect(specialItems(profile({ firm: true, role })).map((item) => item.id)).toEqual(['reports', 'exchange', 'allocation', 'groups']);
  });

  it('gives a firm submitter Reports only: the pill is Expenses only and Groups total everyone', () => {
    expect(specialItems(profile({ firm: true, role: 'SUBMITTER' })).map((item) => item.id)).toEqual(['reports']);
  });

  it('points each row at its existing page; Allocation number opens the check when connected, else the Tax Authority step', () => {
    expect(specialItems(profile()).map((item) => specialPath(P, item.id, true))).toEqual(['/reports', `/p/${P}/conversions`, `/p/${P}/expenses`, `/p/${P}/expenses/groups`]);
    expect(specialSearch('allocation', true)).toEqual({ allocationCheck: true });
    expect(specialPath(P, 'allocation')).toBe(`/p/${P}/you/invoicing`);
    expect(specialSearch('allocation', false)).toEqual({ step: 'taxAuthority' });
    expect(specialSearch('exchange', true)).toBeUndefined();
  });
});
