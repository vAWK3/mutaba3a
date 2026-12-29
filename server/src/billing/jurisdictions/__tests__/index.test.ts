import { describe, expect, it } from 'vitest';
import { billingTaxes, isRateOf, NO_BILLING_TAXES, parseBillingTaxJurisdictions } from '../index.js';
import { IL_BILLING_TAX } from '../il/index.js';
import { BOTH_ON, WITH_ZZ, ZZ_ON, ZZ_TAX } from './fake-layer.js';

describe('BILLING_TAX_JURISDICTIONS', () => {
  it.each(['', '  '])('empty (%j) is no country', (raw) => expect(parseBillingTaxJurisdictions(raw)).toEqual([]));
  it('reads codes trimmed, upper-cased and once each', () => expect(parseBillingTaxJurisdictions(' il, IL ')).toEqual(['IL']));
  it.each(['ISR', 'IL,', '1L', 'IL;JO'])('refuses %j, which is not a list of codes', (raw) => expect(() => parseBillingTaxJurisdictions(raw)).toThrow(/two-letter country codes/));
  it('refuses a country with no layer, and names it', () => expect(() => parseBillingTaxJurisdictions('IL,JO')).toThrow(/no billing tax layer for JO/));
});

describe('which country taxes are live', () => {
  it('none by default: Israel is known, not charged', () => {
    expect(NO_BILLING_TAXES.list()).toEqual([]);
    expect(NO_BILLING_TAXES.live('IL')).toBeNull();
    expect(NO_BILLING_TAXES.known('IL')).toBe(IL_BILLING_TAX);
  });
  it('Israel on is 18% there and nothing elsewhere', () => {
    const taxes = billingTaxes(['IL']);
    expect(taxes.live('IL')).toMatchObject({ country: 'IL', percent: 18, name: 'VAT' });
    expect(taxes.live('JO')).toBeNull();
    expect(taxes.live(null)).toBeNull();
    expect(taxes.known(null)).toBeNull();
  });
  it('a second country is a layer and its code; each switches alone', () => {
    expect(ZZ_ON.live('ZZ')).toBe(ZZ_TAX);
    expect(ZZ_ON.live('IL')).toBeNull();
    expect(BOTH_ON.list().map((l) => l.country)).toEqual(['IL', 'ZZ']);
    expect(parseBillingTaxJurisdictions('zz', WITH_ZZ)).toEqual(['ZZ']);
  });
  it('refuses a code with no layer', () => expect(() => billingTaxes(['JO'])).toThrow(/JO/));
});

describe('isRateOf', () => {
  const rate = { active: true, inclusive: false, country: 'IL', percentage: 18, metadata: { mtb3a_vat: 'IL' } };
  it('is the rate our script made', () => expect(isRateOf(IL_BILLING_TAX, rate)).toBe(true));
  it.each([{ active: false }, { inclusive: true }, { country: 'ZZ' }, { percentage: 17 }, { metadata: {} }, { metadata: null }])('is not one with %j', (over) => expect(isRateOf(IL_BILLING_TAX, { ...rate, ...over })).toBe(false));
});
