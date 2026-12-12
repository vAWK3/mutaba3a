import { describe, expect, it } from 'vitest';
import { profile } from '../../__tests__/harness';
import { specialItems, specialPath } from '../specialItems';

const P = '11111111-1111-4111-8111-111111111111';

/** MUT-1430 (ADR-486), MUT-1661: which rows the ✦ More menu has for a profile; Reports is first for everyone. The menu is never a page. */
describe('specialItems', () => {
  it('gives a profile without roles Reports, Currency exchange and Groups, in that order', () => {
    expect(specialItems(profile()).map((item) => item.id)).toEqual(['reports', 'exchange', 'groups']);
  });

  it('gives an owner and a bookkeeper both rows', () => {
    for (const role of ['OWNER', 'BOOKKEEPER'] as const) expect(specialItems(profile({ firm: true, role })).map((item) => item.id)).toEqual(['reports', 'exchange', 'groups']);
  });

  it('gives a firm submitter Reports only: the pill is Expenses only and Groups total everyone', () => {
    expect(specialItems(profile({ firm: true, role: 'SUBMITTER' })).map((item) => item.id)).toEqual(['reports']);
  });

  it('points each row at its existing page', () => {
    expect(specialItems(profile()).map((item) => specialPath(P, item.id))).toEqual(['/reports', `/p/${P}/conversions`, `/p/${P}/expenses/groups`]);
  });
});
