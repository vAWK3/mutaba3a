import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { cardFieldsOf, emptyDraftOf, fieldProblemOf, issuingNumberOf, onlyTaxIdentityMissing, ownerNamesOf, patchOfCard, problemsOf, reminderHolds, taxDetailsRoleOf, taxIdentityRefusal, type TaxDetailsDraft } from '../taxDetailsGap';

/** MUT-1856 (ADR-541): the issue drawer's tax details card, as pure rules. */

const NONE = { companyNumber: null, idNumber: null, vatFileNumber: null };
const draft = (over: Partial<TaxDetailsDraft> = {}): TaxDetailsDraft => ({ ...emptyDraftOf(null), ...over });

describe('which number a type needs', () => {
  it.each([
    ['COMPANY', 'companyNumber'],
    ['NONPROFIT', 'companyNumber'],
    ['PARTNERSHIP', 'companyNumber'],
    ['LICENSED', 'idNumber'],
    ['EXEMPT', 'idNumber'],
    ['', null],
  ] as const)('%s needs %s', (type, number) => expect(issuingNumberOf(type)).toBe(number));
});

describe('the fields the card shows', () => {
  it('without a type: the type and the legal name; the number appears once a type is chosen', () => {
    expect(cardFieldsOf(['businessType', 'legalName'], draft(), null)).toEqual(['businessType', 'legalName']);
    expect(cardFieldsOf(['businessType', 'legalName'], draft({ businessType: 'COMPANY' }), { ...NONE })).toEqual(['businessType', 'legalName', 'companyNumber']);
    expect(cardFieldsOf(['businessType', 'legalName'], draft({ businessType: 'LICENSED' }), { ...NONE })).toEqual(['businessType', 'legalName', 'idNumber']);
  });
  it('only what is missing: a legal name and a type already there are not asked', () => {
    expect(cardFieldsOf(['companyNumber'], draft({ businessType: 'COMPANY', legalName: 'Studio' }), { ...NONE })).toEqual(['companyNumber']);
  });
  it('a dealer with a VAT file number or a sealed ID holds its number', () => {
    expect(cardFieldsOf([], draft({ businessType: 'LICENSED' }), { ...NONE, vatFileNumber: '516123452' })).toEqual([]);
    expect(cardFieldsOf([], draft({ businessType: 'EXEMPT' }), { ...NONE, idNumber: { last4: '1234' } })).toEqual([]);
  });
});

describe('what can be sent', () => {
  it('an empty field and a wrong check digit are problems; a good number and a name are not', () => {
    expect(fieldProblemOf('legalName', draft({ legalName: '  ' }))).toBe('empty');
    expect(fieldProblemOf('businessType', draft())).toBe('empty');
    expect(fieldProblemOf('companyNumber', draft({ companyNumber: '' }))).toBe('empty');
    expect(fieldProblemOf('companyNumber', draft({ companyNumber: '515234566' }))).toBe('invalid');
    expect(fieldProblemOf('companyNumber', draft({ companyNumber: '515234565' }))).toBeNull();
    expect(fieldProblemOf('idNumber', draft({ idNumber: '5152' }))).toBe('invalid');
    expect(problemsOf(['legalName', 'companyNumber'], draft({ legalName: 'Studio', companyNumber: '515234565' }))).toEqual([]);
  });
  it('the PUT carries only the card fields, trimmed and digits only', () => {
    expect(patchOfCard(['businessType', 'legalName', 'companyNumber'], draft({ businessType: 'COMPANY', legalName: ' Studio ', companyNumber: '515-234-565', idNumber: '123' }))).toEqual({
      businessType: 'COMPANY',
      legalName: 'Studio',
      companyNumber: '515234565',
    });
  });
});

describe('who sees what', () => {
  const owners = [
    { userId: 'u1', name: 'Nour', email: 'n@x', creator: true },
    { userId: 'u2', name: null, email: 'o@x', creator: false },
    { userId: 'u3', name: 'Rami', email: 'r@x', creator: false },
  ];
  it('a bookkeeper asks; the creator is the owner and another owner a co-owner; anyone else sees no card', () => {
    expect(taxDetailsRoleOf({ role: 'BOOKKEEPER', owned: false, owners: null }, 'u9')).toBe('bookkeeper');
    expect(taxDetailsRoleOf({ role: null, owned: true, owners }, 'u1')).toBe('owner');
    expect(taxDetailsRoleOf({ role: null, owned: true, owners }, 'u3')).toBe('co_owner');
    expect(taxDetailsRoleOf({ role: 'SUBMITTER', owned: false, owners: null }, 'u9')).toBeNull();
    expect(taxDetailsRoleOf({ role: null, owned: false, owners: null }, 'u9')).toBeNull();
  });
  it('the owners line names the owners who have a name', () => expect(ownerNamesOf({ owners })).toEqual(['Nour', 'Rami']));
  it('the card shows when only the tax identity blocks', () => {
    expect(onlyTaxIdentityMissing({ missing: ['TAX_IDENTITY'] })).toBe(true);
    expect(onlyTaxIdentityMissing({ missing: ['TAX_IDENTITY', 'DETAILS'] })).toBe(false);
    expect(onlyTaxIdentityMissing({ missing: [] })).toBe(false);
  });
});

describe('the reminder and the refusal', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  it('holds for 24 hours', () => {
    expect(reminderHolds('2026-12-13T09:41:00Z', now)).toBe(true);
    expect(reminderHolds('2026-12-12T11:59:00Z', now)).toBe(false);
    expect(reminderHolds(null, now)).toBe(false);
  });
  it('the 409 that lists TAX_IDENTITY is told apart from the other setup refusals', () => {
    const refused = (missing: string[]) => new ApiError(409, 'CONFLICT', 'x', { reason: 'ISSUING_SETUP_INCOMPLETE', missing }, 'req');
    expect(taxIdentityRefusal(refused(['TAX_IDENTITY']))).toBe(true);
    expect(taxIdentityRefusal(refused(['DETAILS']))).toBe(false);
    expect(taxIdentityRefusal(new Error('x'))).toBe(false);
  });
});
