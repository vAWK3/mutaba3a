import { describe, expect, it } from 'vitest';
import type { HostedProfile, Me } from '../../api/client';
import { asksCurrencies, offeredCurrencies } from '../currencyChoice';

/** MUT-2773: who chooses currencies, and what the pickers then offer. */
const me = (features: string[]) => ({ user: { features }, countryLayers: [{ country: 'IL', currency: 'ILS', capabilities: [] }] }) as unknown as Me;
const profile = (currencies: HostedProfile['currencies']) => ({ currencies });

describe('asksCurrencies', () => {
  it('asks only for a country without rules of its own, with core invoicing on', () => {
    expect(asksCurrencies(me(['core_invoicing']), 'PS')).toBe(true);
    expect(asksCurrencies(me(['core_invoicing']), 'IL')).toBe(false);
    expect(asksCurrencies(me(['core_invoicing']), '')).toBe(false);
    expect(asksCurrencies(me([]), 'PS')).toBe(false);
  });
});

describe('offeredCurrencies', () => {
  it('offers everything while never asked', () => {
    expect(offeredCurrencies(profile([]))).toEqual(['USD', 'ILS', 'EUR', 'JOD', 'GBP', 'EGP', 'LBP', 'KWD']);
  });

  it('offers the chosen ones, keeping the one already on a record', () => {
    expect(offeredCurrencies(profile(['ILS', 'JOD']))).toEqual(['ILS', 'JOD']);
    expect(offeredCurrencies(profile(['ILS']), 'USD')).toEqual(['USD', 'ILS']);
  });
});
