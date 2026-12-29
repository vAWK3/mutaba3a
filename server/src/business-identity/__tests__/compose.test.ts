import { describe, expect, it } from 'vitest';
import { copyChanges, issuerCopyOf, printedNumberOf, type IdentityFacts } from '../compose.js';

/** MUT-1962 (MUT-1949, ADR-554): what the issuer copy holds, from the identity and the profile address. */
const facts = (over: Partial<IdentityFacts>): IdentityFacts => ({ legalName: 'Haddad Studio', businessType: 'LICENSED', companyNumber: null, vatFileNumber: null, ...over });
const ADDRESS = { addressLine1: 'Main St 1', city: 'Nazareth' };

describe('printedNumberOf', () => {
  it.each(['COMPANY', 'NONPROFIT', 'PARTNERSHIP'] as const)('%s prints its company number', (businessType) => {
    expect(printedNumberOf(facts({ businessType, companyNumber: '515251312' }), '123456782')).toEqual({ kind: 'companyNumber', value: '515251312' });
  });

  it('a dealer prints the VAT file when it has one, else the ID', () => {
    expect(printedNumberOf(facts({ vatFileNumber: '300000007' }), '123456782')).toEqual({ kind: 'vatFileNumber', value: '300000007' });
    expect(printedNumberOf(facts({ businessType: 'EXEMPT' }), '123456782')).toEqual({ kind: 'idNumber', value: '123456782' });
  });

  it('no type, or no number for the type, prints nothing', () => {
    expect(printedNumberOf(facts({ businessType: null }), '123456782')).toBeNull();
    expect(printedNumberOf(facts({ businessType: 'COMPANY' }), '123456782')).toBeNull();
    expect(printedNumberOf(facts({}), null)).toBeNull();
    expect(printedNumberOf(null, '123456782')).toBeNull();
  });
});

describe('issuerCopyOf', () => {
  it('copies the name, the dealer type, the number and the address', () => {
    expect(issuerCopyOf(facts({ businessType: 'PARTNERSHIP', companyNumber: '550000005', legalName: '  Haddad & Co  ' }), null, ADDRESS, 'IL')).toEqual({ legalName: 'Haddad & Co', dealerType: 'LICENSED', vatId: '550000005', address: 'Main St 1', city: 'Nazareth' });
  });

  it('leaves out what the owners do not hold, so the issuer keeps its own', () => {
    expect(issuerCopyOf(facts({ legalName: null, businessType: null }), null, null, 'IL')).toEqual({});
    expect(issuerCopyOf(facts({}), null, { addressLine1: 'Main St 1', city: null }, 'IL')).toEqual({ legalName: 'Haddad Studio', dealerType: 'LICENSED' });
  });

  it('outside Israel the issuer keeps its own number', () => {
    expect(issuerCopyOf(facts({}), '123456782', null, 'DE')).not.toHaveProperty('vatId');
  });
});

describe('copyChanges', () => {
  const issuer = { legalName: 'Haddad Studio', dealerType: 'LICENSED', vatId: '123456782', address: 'Main St 1', city: 'Nazareth' };

  it('names the fields that would change', () => {
    expect(copyChanges(issuer, { legalName: 'Haddad Studio', vatId: '300000007', city: 'Haifa' })).toEqual(['vatId', 'city']);
  });

  it('nothing when equal, absent, or there is no issuer yet', () => {
    expect(copyChanges(issuer, issuerCopyOf(facts({}), '123456782', ADDRESS, 'IL'))).toEqual([]);
    expect(copyChanges(issuer, {})).toEqual([]);
    expect(copyChanges(null, { vatId: '300000007' })).toEqual([]);
  });

  it('an issuer field that is null counts as different', () => {
    expect(copyChanges({ ...issuer, address: null }, { address: 'Main St 1' })).toEqual(['address']);
  });
});
