import { describe, it, expect } from 'vitest';
import type { TaxIdentity } from '../../api/client';
import { addressFilled, gapsOf, groupOfGap, openGroupsOf } from '../identityGroups';
import { factRowsOf } from '../identityFactRows';
import { patchTakenBy } from '../taxIdentityRules';
import { TRACK_INFO_URL } from '../taxAuthorityLinks';

/** MUT-1948 (option B): which group a gap belongs to, which groups open by themselves, what each group reads as. */

const whole: TaxIdentity = {
  legalName: 'Safa Ltd',
  tradeName: null,
  businessType: 'LICENSED',
  incomeTaxTrack: 'REGULAR',
  activity: 'SERVICES',
  companyNumber: null,
  idNumber: { last4: '1234' },
  withholdingFileNumber: '912345678',
  vatFileNumber: null,
  answeredAt: null,
  laterAt: null,
  fieldChanges: {},
  changedByAccountant: [],
  version: 1,
  warnings: [],
};
const t = (key: string) => key;

describe('identity groups', () => {
  it('maps each gap to its group and lists gaps in form order', () => {
    expect(groupOfGap('legalName')).toBe('name');
    expect(groupOfGap('businessType')).toBe('type');
    expect(groupOfGap('companyNumber')).toBe('numbers');
    expect(groupOfGap('idNumber')).toBe('numbers');
    expect(groupOfGap('address')).toBe('address');
    expect(gapsOf(new Set(['idNumber', 'legalName']), true)).toEqual(['legalName', 'idNumber', 'address']);
    expect(gapsOf(undefined, false)).toEqual([]);
  });

  it('a whole identity opens nothing; a gap or an empty group opens its own', () => {
    expect([...openGroupsOf(whole, { gaps: [], withAddress: true, address: { line1: 'a', city: 'b' } })]).toEqual([]);
    expect([...openGroupsOf(whole, { gaps: ['idNumber'], withAddress: false, address: undefined })]).toEqual(['numbers']);
    expect([...openGroupsOf({ ...whole, legalName: ' ' }, { gaps: [], withAddress: false, address: undefined })]).toEqual(['name']);
    expect([...openGroupsOf(whole, { gaps: [], withAddress: true, address: null })]).toEqual(['address']);
  });

  it('the address group never opens where the form has none', () => {
    expect(openGroupsOf(whole, { gaps: ['address'], withAddress: false, address: undefined }).has('address')).toBe(false);
  });

  it('an address is filled only with both street and city', () => {
    expect(addressFilled({ line1: 'Main', city: 'Nazareth' })).toBe(true);
    expect(addressFilled({ line1: 'Main', city: ' ' })).toBe(false);
    expect(addressFilled(null)).toBe(false);
  });
});

describe('fact rows', () => {
  const ctx = { t, identity: whole, changed: new Set(['withholdingFileNumber']), changedLabel: 'changed' };

  it('numbers: only what the type takes, the ID masked, the withholding file marked as changed', () => {
    const rows = factRowsOf('numbers', ctx);
    expect(rows.map((r) => r.field)).toEqual(['idNumber', 'withholdingFileNumber']);
    expect(rows[0]!.value).toBe('•••••1234');
    expect(rows[1]!.changedLabel).toBe('changed');
  });

  it('a company reads its company number and no ID', () => {
    const rows = factRowsOf('numbers', { ...ctx, identity: { ...whole, businessType: 'COMPANY', companyNumber: '516123452', idNumber: null } });
    expect(rows.map((r) => r.field)).toEqual(['companyNumber', 'withholdingFileNumber']);
  });

  it('the type group shows the track for a dealer only', () => {
    expect(factRowsOf('type', ctx).map((r) => r.field)).toEqual(['businessType', 'incomeTaxTrack', 'activity']);
    expect(factRowsOf('type', { ...ctx, identity: { ...whole, businessType: 'COMPANY', incomeTaxTrack: null } }).map((r) => r.field)).toEqual(['businessType', 'activity']);
  });
});

describe('patch for the final type', () => {
  it('drops a number the final type does not take', () => {
    expect(patchTakenBy({ idNumber: '123456782', businessType: 'COMPANY' }, 'COMPANY')).toEqual({ businessType: 'COMPANY' });
    expect(patchTakenBy({ companyNumber: '516123452' }, 'LICENSED')).toEqual({});
    expect(patchTakenBy({ idNumber: '123456782' }, 'LICENSED')).toEqual({ idNumber: '123456782' });
  });
});

describe('Tax Authority links', () => {
  it('one https gov.il page per track', () => {
    for (const url of Object.values(TRACK_INFO_URL)) expect(new URL(url).origin).toBe('https://www.gov.il');
    expect(Object.keys(TRACK_INFO_URL).sort()).toEqual(['REGULAR', 'SMALL_BUSINESS']);
  });
});
