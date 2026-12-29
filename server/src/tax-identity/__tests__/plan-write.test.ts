import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { parseWithholdingFile } from '../../jurisdictions/il/withholding-file.js';
import { dealerTypeOf } from '../business-type.js';
import { EMPTY_TAX_IDENTITY, planTaxIdentityWrite, type TaxIdentityCurrent, type TaxIdentityPatch } from '../plan-write.js';

/** MUT-1406 (ADR-474 d1, d4): one write to a tax identity, decided without the store. */
const digest = (id: { value: string }) => `digest:${id.value}`;
const plan = (patch: TaxIdentityPatch, current: TaxIdentityCurrent = EMPTY_TAX_IDENTITY, issuerExists = false) => planTaxIdentityWrite(current, patch, { digest, issuerExists, registrationNumbers: true });
const reasonOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof ApiError) return { status: err.status, ...(err.details as object) };
    throw err;
  }
  return null;
};

describe('validators', () => {
  it('a withholding file is 9 digits; dashes and spaces drop; one not starting with 9 is unusual, never refused', () => {
    expect(parseWithholdingFile('91-234-5678')).toEqual({ ok: true, value: '912345678', unusual: false });
    expect(parseWithholdingFile('512345678')).toEqual({ ok: true, value: '512345678', unusual: true });
    for (const bad of ['91234567', '9123456789', '000000000', 'abcdefghi']) expect(parseWithholdingFile(bad)).toEqual({ ok: false });
  });

  it('company and VAT file numbers: check digit, padding, dashes; all-zero and a wrong digit refused', () => {
    expect(plan({ companyNumber: '51-525131-2', vatFileNumber: '18' }).values).toMatchObject({ companyNumber: '515251312', vatFileNumber: '000000018' });
    expect(reasonOf(() => plan({ companyNumber: '515251319' }))).toMatchObject({ status: 422, reason: 'TAX_ID_INVALID', field: 'companyNumber' });
    expect(reasonOf(() => plan({ vatFileNumber: '000000000' }))).toMatchObject({ reason: 'TAX_ID_INVALID', field: 'vatFileNumber' });
  });

  it('an ID number is an Israeli ID with its check digit (no passport)', () => {
    expect(plan({ idNumber: ' 12345678-2 ' }).idNumber).toEqual({ type: 'IL_ID', value: '123456782' });
    expect(reasonOf(() => plan({ idNumber: '123456789' }))).toMatchObject({ reason: 'ID_NUMBER_INVALID', field: 'idNumber' });
    expect(reasonOf(() => plan({ idNumber: 'P1234567' }))).toMatchObject({ reason: 'ID_NUMBER_INVALID' });
  });

  it('a withholding file of 8 digits is refused; one not starting with 9 saves with a warning', () => {
    expect(reasonOf(() => plan({ withholdingFileNumber: '12345678' }))).toMatchObject({ reason: 'WITHHOLDING_FILE_INVALID', field: 'withholdingFileNumber' });
    const saved = plan({ withholdingFileNumber: '512345678' });
    expect(saved.values.withholdingFileNumber).toBe('512345678');
    expect(saved.warnings).toEqual(['WITHHOLDING_FILE_UNUSUAL']);
    expect(plan({ withholdingFileNumber: '912345678' }).warnings).toEqual([]);
  });

  it('names are trimmed, empty is null, and at most 200 characters', () => {
    expect(plan({ legalName: '  Haddad Ltd ', tradeName: '' }).values).toMatchObject({ legalName: 'Haddad Ltd', tradeName: null });
    expect(reasonOf(() => plan({ tradeName: 'x'.repeat(201) }))).toMatchObject({ status: 422, field: 'tradeName' });
  });
});

describe('absent keeps, null clears', () => {
  const current: TaxIdentityCurrent = { ...EMPTY_TAX_IDENTITY, legalName: 'Haddad', tradeName: 'Studio', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', withholdingFileNumber: '912345678', idNumberDigest: 'digest:123456782' };

  it('keeps what the patch leaves out and reports nothing changed', () => {
    const p = plan({}, current);
    expect(p.values).toMatchObject({ legalName: 'Haddad', tradeName: 'Studio', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', withholdingFileNumber: '912345678' });
    expect(p).toMatchObject({ idNumber: undefined, changed: [], tradeNameChanged: false });
  });

  it('null clears, and the cleared registration fields are reported; the trade name is not a registration field', () => {
    const p = plan({ withholdingFileNumber: null, idNumber: null, tradeName: null }, current);
    expect(p.values).toMatchObject({ withholdingFileNumber: null, tradeName: null });
    expect(p.idNumber).toBeNull();
    expect(p.changed).toEqual(['idNumber', 'withholdingFileNumber']);
    expect(p.tradeNameChanged).toBe(true);
  });

  it('the same ID number again is no change', () => {
    expect(plan({ idNumber: '123456782' }, current)).toMatchObject({ idNumber: undefined, changed: [] });
  });
});

describe('business type rules', () => {
  it('a company’s track is COMPANY, forced; any other track is refused', () => {
    expect(plan({ businessType: 'COMPANY' }).values.incomeTaxTrack).toBe('COMPANY');
    expect(reasonOf(() => plan({ businessType: 'COMPANY', incomeTaxTrack: 'REGULAR' }))).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE', field: 'incomeTaxTrack' });
  });

  it('the COMPANY track only with a company; a nonprofit has no track', () => {
    expect(reasonOf(() => plan({ businessType: 'LICENSED', incomeTaxTrack: 'COMPANY' }))).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE' });
    expect(reasonOf(() => plan({ incomeTaxTrack: 'COMPANY' }))).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE' });
    expect(reasonOf(() => plan({ businessType: 'NONPROFIT', incomeTaxTrack: 'REGULAR' }))).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE' });
    expect(plan({ businessType: 'NONPROFIT' }, { ...EMPTY_TAX_IDENTITY, businessType: 'LICENSED', incomeTaxTrack: 'REGULAR' }).values.incomeTaxTrack).toBeNull();
  });

  it('leaving a company drops its implied track; the track stays null until set', () => {
    const p = plan({ businessType: 'LICENSED' }, { ...EMPTY_TAX_IDENTITY, businessType: 'COMPANY', incomeTaxTrack: 'COMPANY' });
    expect(p.values.incomeTaxTrack).toBeNull();
    expect(p.changed).toEqual(['businessType', 'incomeTaxTrack']);
    expect(plan({ businessType: 'EXEMPT' }).values.incomeTaxTrack).toBeNull();
    expect(plan({ businessType: 'EXEMPT', incomeTaxTrack: 'SMALL_BUSINESS' }).values.incomeTaxTrack).toBe('SMALL_BUSINESS');
  });

  it('a company number not for a person, an ID number not for a company or nonprofit; a partnership takes both', () => {
    expect(reasonOf(() => plan({ businessType: 'LICENSED', companyNumber: '515251312' }))).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE', field: 'companyNumber' });
    expect(reasonOf(() => plan({ businessType: 'COMPANY', idNumber: '123456782' }))).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE', field: 'idNumber' });
    expect(plan({ businessType: 'PARTNERSHIP', companyNumber: '515251312', idNumber: '123456782' }).changed).toEqual(['businessType', 'companyNumber', 'idNumber']);
  });

  it('a partnership issues and files VAT as a licensed dealer', () => {
    expect(dealerTypeOf('PARTNERSHIP')).toBe('LICENSED');
    expect(dealerTypeOf('EXEMPT')).toBe('EXEMPT');
  });
});

describe('with invoicing set up', () => {
  const current: TaxIdentityCurrent = { ...EMPTY_TAX_IDENTITY, legalName: 'Haddad', businessType: 'LICENSED' };
  it('the legal name and business type can change but not be cleared', () => {
    expect(reasonOf(() => plan({ legalName: null }, current, true))).toMatchObject({ reason: 'ISSUER_FIELD_REQUIRED', field: 'legalName' });
    expect(reasonOf(() => plan({ businessType: null }, current, true))).toMatchObject({ reason: 'ISSUER_FIELD_REQUIRED', field: 'businessType' });
    expect(plan({ legalName: 'Haddad & Co' }, current, true).changed).toEqual(['legalName']);
  });
});
