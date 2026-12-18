import { describe, expect, it } from 'vitest';
import type { Customer } from '../../api/client';
import { clientsWithoutTaxId, firstClientWithoutTaxId } from '../noTaxId';

const c = (over: Partial<Customer>): Customer => ({ id: 'x', name: 'X', noTaxId: false, status: 'ACTIVE', ...over }) as Customer;

describe('clientsWithoutTaxId (MUT-1899)', () => {
  it('lists only active clients the server flags, by name', () => {
    const list = clientsWithoutTaxId([c({ id: '1', name: 'Nasser', noTaxId: true }), c({ id: '2', name: 'Haddad', noTaxId: true }), c({ id: '3', name: 'Cohen' }), c({ id: '4', name: 'Old', noTaxId: true, status: 'ARCHIVED' })]);
    expect(list.map((x) => x.id)).toEqual(['2', '1']);
  });
  it('is empty with nothing loaded and has no first client', () => {
    expect(clientsWithoutTaxId(undefined)).toEqual([]);
    expect(firstClientWithoutTaxId(undefined)).toBeNull();
  });
  it('opens the first client by name', () => {
    expect(firstClientWithoutTaxId([c({ id: '1', name: 'Nasser', noTaxId: true }), c({ id: '2', name: 'Haddad', noTaxId: true })])).toBe('2');
  });
});
