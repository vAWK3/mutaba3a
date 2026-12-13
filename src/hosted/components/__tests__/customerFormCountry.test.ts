import { describe, expect, it } from 'vitest';
import type { Customer } from '../../api/client';
import { customerBodyOf, customerFormOf, withHomeCountry } from '../customerFormValues';

/** MUT-1958: the details form's Israel is a country the person chose, so it saves as IL, never as "none" (null), which the issue drawer asks about. */
const client = (country: string | null) => ({ id: 'c1', name: 'Acme', version: 3, kind: 'BUSINESS', contactName: null, taxId: null, email: null, phone: null, address: null, country }) as unknown as Customer;

describe('the details form saves Israel as IL', () => {
  it('moving a client from Australia to Israel sends IL, not null', () => {
    const values = { ...customerFormOf(client('AU')), country: '' };
    expect(customerBodyOf(withHomeCountry(values, 'IL'), null)).toMatchObject({ country: 'IL' });
  });

  it('saving a client with no country with Israel shown sends IL', () => {
    expect(customerBodyOf(withHomeCountry(customerFormOf(client(null)), 'IL'), null)).toMatchObject({ country: 'IL' });
  });

  it('a client abroad who is left alone sends no country', () => {
    expect(customerBodyOf(withHomeCountry(customerFormOf(client('DE')), 'IL'), null)).not.toHaveProperty('country');
  });
});
