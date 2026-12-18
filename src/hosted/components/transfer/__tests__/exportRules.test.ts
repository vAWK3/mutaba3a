import { describe, expect, it } from 'vitest';
import { exportFilters } from '../exportRules';

describe('exportFilters (MUT-2222)', () => {
  it('sends the list as filtered: empty and paging keys left out, arrays kept', () => {
    expect(exportFilters({ q: 'haddad', currency: undefined, state: '', sort: 'date_asc', limit: 50, cursor: 'x', billing: 'true', ids: ['a', 'b'] })).toEqual({ q: 'haddad', sort: 'date_asc', billing: 'true', ids: ['a', 'b'] });
  });
});
