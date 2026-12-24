import { describe, expect, it } from 'vitest';
import { profile } from '../../__tests__/harness';
import { specialItems, specialPath } from '../specialItems';

const P = '11111111-1111-4111-8111-111111111111';

/** MUT-1430 (ADR-486), MUT-1661: which rows the ✦ More menu has for a profile; Reports is first for everyone. The menu is never a page. MUT-1935: the allocation check is a tile now (`quickEntries.test.ts`). */
describe('specialItems', () => {
  it('gives a business and a personal profile Reports, Currency exchange and Groups (an older server names no expense_events), in that order', () => {
    expect(specialItems(profile()).map((item) => item.id)).toEqual(['reports', 'exchange', 'groups']);
    expect(specialItems(profile({ type: 'PERSONAL' })).map((item) => item.id)).toEqual(['reports', 'exchange', 'groups']);
  });

  it('gives an owner and a bookkeeper every row', () => {
    for (const role of ['OWNER', 'BOOKKEEPER'] as const) expect(specialItems(profile({ firm: true, role })).map((item) => item.id)).toEqual(['reports', 'exchange', 'groups']);
  });

  it('gives a Bookkeeper the Ledger where the server names it, never an owner (MUT-1288)', () => {
    const ids = (role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER') => specialItems(profile({ firm: true, role }), ['general_ledger']).map((item) => item.id);
    expect(ids('BOOKKEEPER')).toEqual(['reports', 'ledger', 'exchange', 'groups']);
    expect(ids('OWNER')).not.toContain('ledger');
    expect(ids('SUBMITTER')).not.toContain('ledger');
    expect(specialPath(P, 'ledger')).toBe(`/p/${P}/ledger`);
  });

  it('gives a firm submitter Reports only: the pill is Expenses only and Groups total everyone', () => {
    expect(specialItems(profile({ firm: true, role: 'SUBMITTER' })).map((item) => item.id)).toEqual(['reports']);
  });

  it('points each row at its existing page', () => {
    expect(specialItems(profile()).map((item) => specialPath(P, item.id))).toEqual(['/reports', `/p/${P}/conversions`, `/p/${P}/expenses/groups`]);
  });

  it('MUT-1457: with projects_v2 on the Groups row is Projects (the matter folder), for everyone but a firm submitter', () => {
    const ids = (p: ReturnType<typeof profile>) => specialItems(p, ['projects_v2']).map((item) => item.id);
    expect(ids(profile())).toEqual(['reports', 'exchange', 'projects']);
    expect(specialItems(profile(), ['projects_v2']).at(-1)?.icon).toBe('matter');
    expect(ids(profile({ firm: true, role: 'SUBMITTER' }))).toEqual(['reports']);
    expect(specialPath(P, 'projects')).toBe(`/p/${P}/projects`);
  });
});

/** MUT-2472 (MUT-2470): Events is the row Groups was, after Projects when projects_v2 is on. */
describe('specialItems: Events', () => {
  const ids = (p: ReturnType<typeof profile>, features: string[]) => specialItems(p, features).map((item) => item.id);
  it('puts Events where Groups was with projects_v2 off', () => {
    expect(ids(profile(), ['expense_events'])).toEqual(['reports', 'exchange', 'events']);
    expect(specialItems(profile(), ['expense_events']).at(-1)?.icon).toBe('trip');
  });
  it('puts Events after Projects with projects_v2 on', () => {
    expect(ids(profile(), ['projects_v2', 'expense_events'])).toEqual(['reports', 'exchange', 'projects', 'events']);
  });
  it('shows a firm submitter no Events row', () => {
    expect(ids(profile({ firm: true, role: 'SUBMITTER' }), ['projects_v2', 'expense_events'])).toEqual(['reports']);
  });
  it('points the row at /events', () => {
    expect(specialPath(P, 'events')).toBe(`/p/${P}/events`);
  });
});
