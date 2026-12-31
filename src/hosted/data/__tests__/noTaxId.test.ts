import { describe, expect, it } from 'vitest';
import type { Customer } from '../../api/client';
import { profile } from '../../__tests__/harness';
import { IN_ISRAEL, IN_JORDAN, IN_PALESTINE, IN_UK, UNCONFIRMED } from '../../__tests__/countryFixtures';
import { clientsWithoutTaxId, firstClientWithoutTaxId, homeClientsWithoutTaxId } from '../noTaxId';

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

describe('homeClientsWithoutTaxId: Home’s suggestion belongs to the Israeli layer (MUT-2754)', () => {
  const clients = [c({ id: '1', name: 'Nasser', noTaxId: true })];
  const business = (jurisdiction?: typeof IN_UK) => profile({ owned: true, type: 'BUSINESS', ...(jurisdiction ? { jurisdiction } : {}) });

  it.each([['a server that says nothing', undefined, 1], ['Israel', IN_ISRAEL, 1], ['not confirmed yet', UNCONFIRMED, 1], ['Palestine', IN_PALESTINE, 0], ['Jordan', IN_JORDAN, 0], ['the United Kingdom', IN_UK, 0]] as const)('%s', (_name, jurisdiction, count) => {
    expect(homeClientsWithoutTaxId(business(jurisdiction), clients)).toHaveLength(count);
  });

  it('a personal profile is never asked', () => {
    expect(homeClientsWithoutTaxId(profile({ owned: true, type: 'PERSONAL', business: false }), clients)).toEqual([]);
  });
});
