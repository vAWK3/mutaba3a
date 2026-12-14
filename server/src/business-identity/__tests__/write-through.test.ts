import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import type { IdentityFacts } from '../compose.js';
import { addressFromIssuer, asIssuerFieldError, identityPatchFromIssuer } from '../write-through.js';

/** MUT-1962 (ADR-554, D8): what an old phone build's PUT /v1/issuer writes to the owners. */
const ID = '123456782';
const facts = (over: Partial<IdentityFacts> = {}): IdentityFacts => ({ legalName: 'Haddad Studio', businessType: 'LICENSED', companyNumber: null, vatFileNumber: null, ...over });

describe('identityPatchFromIssuer', () => {
  it('nothing when the body matches the owners', () => {
    expect(identityPatchFromIssuer({ legalName: ' Haddad Studio ', vatId: ID, dealerType: 'LICENSED' }, facts(), ID)).toEqual({});
  });

  it('a partnership saved as LICENSED stays a partnership', () => {
    expect(identityPatchFromIssuer({ dealerType: 'LICENSED', vatId: '550000005' }, facts({ businessType: 'PARTNERSHIP', companyNumber: '550000005' }), null)).toEqual({});
  });

  it('a new name and type are written', () => {
    expect(identityPatchFromIssuer({ legalName: 'Haddad Ltd', dealerType: 'COMPANY' }, facts(), ID)).toEqual({ legalName: 'Haddad Ltd', businessType: 'COMPANY' });
  });

  it('a company takes the number as its company number', () => {
    expect(identityPatchFromIssuer({ vatId: '515251312' }, facts({ businessType: 'COMPANY' }), null)).toEqual({ companyNumber: '515251312' });
    expect(identityPatchFromIssuer({ vatId: '515251312', dealerType: 'COMPANY' }, facts(), ID)).toEqual({ businessType: 'COMPANY', companyNumber: '515251312' });
  });

  it('a dealer with no ID takes it as the ID; with another ID, as the VAT file; typed back, the VAT file is cleared', () => {
    expect(identityPatchFromIssuer({ vatId: ID }, facts(), null)).toEqual({ idNumber: ID });
    expect(identityPatchFromIssuer({ vatId: '300000007' }, facts(), ID)).toEqual({ vatFileNumber: '300000007' });
    expect(identityPatchFromIssuer({ vatId: ID }, facts({ vatFileNumber: '300000007' }), ID)).toEqual({ vatFileNumber: null });
  });

  it('a 51/52/58 number on a dealer is sent as a company number (the identity refuses it: FIELD_NOT_FOR_TYPE)', () => {
    expect(identityPatchFromIssuer({ vatId: '515251312' }, facts(), ID)).toEqual({ companyNumber: '515251312' });
  });

  it('no identity yet: everything the body holds', () => {
    expect(identityPatchFromIssuer({ legalName: 'Haddad Studio', vatId: ID, dealerType: 'EXEMPT' }, null, null)).toEqual({ legalName: 'Haddad Studio', businessType: 'EXEMPT', idNumber: ID });
  });
});

describe('asIssuerFieldError', () => {
  it('names the issuer field', () => {
    const mapped = asIssuerFieldError(new ApiError('VALIDATION_FAILED', 'x', { reason: 'FIELD_NOT_FOR_TYPE', field: 'companyNumber' })) as ApiError;
    expect(mapped.details).toEqual({ reason: 'FIELD_NOT_FOR_TYPE', field: 'vatId' });
    expect((asIssuerFieldError(new ApiError('VALIDATION_FAILED', 'x', { field: 'businessType' })) as ApiError).details).toEqual({ field: 'dealerType' });
  });

  it('leaves anything else alone', () => {
    const other = new ApiError('CONFLICT', 'x', { field: 'companyNumber' });
    expect(asIssuerFieldError(other)).toBe(other);
  });
});

describe('addressFromIssuer', () => {
  const stored = { addressLine1: 'Main St 1', city: 'Nazareth', postalCode: '16000', addressCountry: 'IL' };
  const none = { addressLine1: null, city: null, postalCode: null, addressCountry: null };

  it('a different address or city replaces the stored one, keeping the postal code and country', () => {
    expect(addressFromIssuer({ address: 'Main St 2', city: null }, stored, 'IL')).toEqual({ ...stored, addressLine1: 'Main St 2' });
  });

  it('the same, empty or absent keeps the stored one', () => {
    expect(addressFromIssuer({ address: 'Main St 1', city: 'Nazareth' }, stored, 'IL')).toBeNull();
    expect(addressFromIssuer({ address: null, city: '' }, stored, 'IL')).toBeNull();
  });

  it('no stored address: both are needed; the country is the issuer’s', () => {
    expect(addressFromIssuer({ address: 'Main St 1' }, none, 'IL')).toBeNull();
    expect(addressFromIssuer({ address: 'Main St 1', city: 'Nazareth' }, none, 'IL')).toEqual({ addressLine1: 'Main St 1', city: 'Nazareth', postalCode: null, addressCountry: 'IL' });
  });
});
