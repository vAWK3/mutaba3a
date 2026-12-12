import { describe, expect, it } from 'vitest';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { countryCode, customerTaxIdGap, customerTaxIdRequiredToIssue, foreignTaxId, issuingFactsOf, taxIdentityGaps, type CustomerTaxFacts, type TaxIdentityIssuingFacts } from '../required.js';

/** MUT-1853 (ADR-541): the pure rules behind TAX_DETAILS_REQUIRED, with the Israeli pack's data. */
const RULE = IL_PACK.taxIdentity.requiredForIssuing;
const facts = (over: Partial<TaxIdentityIssuingFacts> = {}): TaxIdentityIssuingFacts => ({ businessType: 'COMPANY', legalName: 'Barmajiyat Ltd.', companyNumber: '515251312', vatFileNumber: null, hasIdNumber: false, ...over });
const business = (over: Partial<CustomerTaxFacts> = {}): CustomerTaxFacts => ({ kind: 'BUSINESS', taxId: null, taxIdCountry: null, ...over });

describe('taxIdentityGaps', () => {
  it('names the type and the legal name when there is no identity; the number follows the type', () => {
    expect(taxIdentityGaps(null, RULE)).toEqual(['businessType', 'legalName']);
    expect(taxIdentityGaps(facts({ businessType: null, legalName: '  ' }), RULE)).toEqual(['businessType', 'legalName']);
  });

  it.each([
    ['COMPANY', 'companyNumber'],
    ['NONPROFIT', 'companyNumber'],
    ['PARTNERSHIP', 'companyNumber'],
    ['LICENSED', 'idNumber'],
    ['EXEMPT', 'idNumber'],
  ] as const)('%s needs its %s', (businessType, number) => {
    expect(taxIdentityGaps(facts({ businessType, companyNumber: null }), RULE)).toEqual([number]);
  });

  it('a dealer is complete with its sealed ID or its VAT file number; a company only with its company number', () => {
    expect(taxIdentityGaps(facts({ businessType: 'LICENSED', companyNumber: null, hasIdNumber: true }), RULE)).toEqual([]);
    expect(taxIdentityGaps(facts({ businessType: 'EXEMPT', companyNumber: null, vatFileNumber: '123456782' }), RULE)).toEqual([]);
    expect(taxIdentityGaps(facts({ companyNumber: null, vatFileNumber: '123456782', hasIdNumber: true }), RULE)).toEqual(['companyNumber']);
    expect(taxIdentityGaps(facts(), RULE)).toEqual([]);
  });

  it('never asks the income-tax track (Q3)', () => {
    expect(RULE.fields).not.toContain('incomeTaxTrack');
  });

  it('reads the facts of a stored row without its number', () => {
    expect(issuingFactsOf(null)).toBeNull();
    expect(issuingFactsOf({ businessType: 'LICENSED', legalName: 'Sami', companyNumber: null, vatFileNumber: null, idNumberSealed: 'sealed' })).toEqual({ businessType: 'LICENSED', legalName: 'Sami', companyNumber: null, vatFileNumber: null, hasIdNumber: true });
  });
});

describe('the customer rules', () => {
  it('save: a business at home without a number is refused only when the write touches it', () => {
    expect(customerTaxIdGap(business(), true, 'IL')).toBe(true);
    expect(customerTaxIdGap(business({ taxIdCountry: 'IL' }), true, 'IL')).toBe(true);
    expect(customerTaxIdGap(business({ taxId: '   ' }), true, 'IL')).toBe(true);
    expect(customerTaxIdGap(business(), false, 'IL')).toBe(false);
    expect(customerTaxIdGap(business({ taxId: '516123452' }), true, 'IL')).toBe(false);
    expect(customerTaxIdGap(business({ taxIdCountry: 'DE' }), true, 'IL')).toBe(false);
    expect(customerTaxIdGap({ kind: 'PERSON', taxId: null, taxIdCountry: null }, true, 'IL')).toBe(false);
  });

  it('issue: only the pack’s tax documents (Q2), only a business at home without a number', () => {
    for (const docType of ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE'] as const) expect(customerTaxIdRequiredToIssue(business(), docType, IL_PACK), docType).toBe(true);
    for (const docType of ['RECEIPT', 'PAYMENT_REQUEST'] as const) expect(customerTaxIdRequiredToIssue(business(), docType, IL_PACK), docType).toBe(false);
    expect(customerTaxIdRequiredToIssue(null, 'TAX_INVOICE', IL_PACK)).toBe(false);
    expect(customerTaxIdRequiredToIssue(business({ taxIdCountry: 'FR' }), 'TAX_INVOICE', IL_PACK)).toBe(false);
    expect(customerTaxIdRequiredToIssue({ kind: 'PERSON', taxId: null, taxIdCountry: null }, 'TAX_INVOICE', IL_PACK)).toBe(false);
  });

  it('a foreign number is trimmed, upper-cased, 1–32 of A–Z 0–9 space dot dash', () => {
    expect(foreignTaxId(' de  123.45-6 ')).toBe('DE 123.45-6');
    expect(foreignTaxId('')).toBeNull();
    expect(foreignTaxId('x'.repeat(33))).toBeNull();
    expect(foreignTaxId('ü#')).toBeNull();
  });

  it('a country is two letters', () => {
    expect(countryCode(' de ')).toBe('DE');
    expect(countryCode('DEU')).toBeNull();
    expect(countryCode('D1')).toBeNull();
  });
});
