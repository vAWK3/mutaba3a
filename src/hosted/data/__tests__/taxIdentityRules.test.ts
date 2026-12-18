import { describe, it, expect } from 'vitest';
import { ApiError, type Me, type TaxIdentity } from '../../api/client';
import { me as meOf, profile } from '../../__tests__/harness';
import { isBusinessProfile } from '../profileKind';
import {
  asksTrack,
  businessAddressOpen,
  businessDetailsOpen,
  dealerTypeOf,
  draftOf,
  hasValidCheckDigit,
  maskedId,
  numberErrorKey,
  patchOf,
  saveProblemOf,
  setupAnswerOf,
  setupComplete,
  taxIdentityApplies,
  trackAfterTypeChange,
  typePromptDue,
  withholdingUnusual,
} from '../taxIdentityRules';

/** MUT-1409 (epic MUT-1400): the portal's rules for the tax identity; the server owns the real validation. */

const identity = (over: Partial<TaxIdentity> = {}): TaxIdentity => ({
  legalName: 'Safa Garage',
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
  version: 3,
  warnings: [],
  ...over,
});

describe('the setup answer', () => {
  it('asks the track only for a licensed or exempt dealer', () => {
    expect(asksTrack('LICENSED')).toBe(true);
    expect(asksTrack('EXEMPT')).toBe(true);
    for (const type of ['COMPANY', 'PARTNERSHIP', 'NONPROFIT', '', null] as const) expect(asksTrack(type)).toBe(false);
  });

  it('is whole with a type (and a track for a dealer), or with Later', () => {
    expect(setupComplete('', '', false)).toBe(false);
    expect(setupComplete('', '', true)).toBe(true);
    expect(setupComplete('COMPANY', '', false)).toBe(true);
    expect(setupComplete('LICENSED', '', false)).toBe(false);
    expect(setupComplete('LICENSED', 'SMALL_BUSINESS', false)).toBe(true);
  });

  it('sends the track only where one is asked, and nothing for no choice', () => {
    expect(setupAnswerOf('', '')).toBeNull();
    expect(setupAnswerOf('LICENSED', 'REGULAR')).toEqual({ businessType: 'LICENSED', incomeTaxTrack: 'REGULAR' });
    expect(setupAnswerOf('NONPROFIT', 'REGULAR')).toEqual({ businessType: 'NONPROFIT' });
  });

  it('drops a stale track when the type has none of its own', () => {
    expect(trackAfterTypeChange('COMPANY', 'REGULAR')).toBe('');
    expect(trackAfterTypeChange('EXEMPT', 'REGULAR')).toBe('REGULAR');
  });

  it('keeps the dealer type invoicing knows: a partnership issues as a licensed dealer', () => {
    expect(dealerTypeOf('PARTNERSHIP')).toBe('LICENSED');
    expect(dealerTypeOf('NONPROFIT')).toBe('NONPROFIT');
  });
});

describe('numbers, inline', () => {
  it('accepts a number whose check digit holds, padded or with dashes', () => {
    expect(hasValidCheckDigit('123456782')).toBe(true);
    expect(hasValidCheckDigit('12-345-6782')).toBe(true);
    expect(hasValidCheckDigit('000000000')).toBe(false);
    expect(hasValidCheckDigit('123456789')).toBe(false);
  });

  it('says nothing while a number is empty or short, and names the field once it is 9 digits and wrong', () => {
    expect(numberErrorKey('companyNumber', '')).toBeNull();
    expect(numberErrorKey('companyNumber', '5155')).toBeNull();
    expect(numberErrorKey('companyNumber', '123456789')).toBe('hosted.taxIdentity.errors.TAX_ID_INVALID');
    expect(numberErrorKey('idNumber', '123456789')).toBe('hosted.taxIdentity.errors.ID_NUMBER_INVALID');
    expect(numberErrorKey('idNumber', '123456782')).toBeNull();
  });

  it('has no check digit on the withholding file, only a length, and warns (never refuses) when it does not start with 9', () => {
    expect(numberErrorKey('withholdingFileNumber', '123456789')).toBeNull();
    expect(numberErrorKey('withholdingFileNumber', '1234567890')).toBe('hosted.taxIdentity.errors.WITHHOLDING_FILE_INVALID');
    expect(withholdingUnusual('123456789')).toBe(true);
    expect(withholdingUnusual('912345678')).toBe(false);
    expect(withholdingUnusual('12')).toBe(false);
  });
});

describe('what Save sends', () => {
  const before = draftOf(identity(), null);

  it('sends only what changed; a cleared field is null', () => {
    expect(patchOf(before, { ...before }, { idRevealed: false })).toEqual({});
    expect(patchOf(before, { ...before, tradeName: ' Safa ', withholdingFileNumber: '' }, { idRevealed: false })).toEqual({ tradeName: 'Safa', withholdingFileNumber: null });
  });

  it('MUT-1416: the line of business is sent only when it changed, and an old identity reads as Services', () => {
    expect(before.activity).toBe('SERVICES');
    expect(patchOf(before, { ...before, activity: 'LIBERAL_PROFESSION' }, { idRevealed: false })).toEqual({ activity: 'LIBERAL_PROFESSION' });
  });

  it('never sends a masked ID number back; sends it once it was revealed and edited', () => {
    expect(patchOf(before, { ...before, idNumber: '123456782' }, { idRevealed: false })).toEqual({});
    const revealed = { ...before, idNumber: '123456782' };
    expect(patchOf(revealed, { ...revealed, idNumber: '987654321' }, { idRevealed: true })).toEqual({ idNumber: '987654321' });
  });

  it('shows the last four masked', () => {
    expect(maskedId('1234')).toBe('•••••1234');
    expect(maskedId(null)).toBe('');
  });
});

describe('a refused save', () => {
  const refused = (status: number, code: string, reason: string, field?: string) => new ApiError(status, code as never, 'x', { reason, ...(field ? { field } : {}) });

  it('puts the server reason under the field it names', () => {
    expect(saveProblemOf(refused(422, 'VALIDATION_FAILED', 'TAX_ID_INVALID', 'companyNumber'))).toEqual({ kind: 'field', field: 'companyNumber', key: 'hosted.taxIdentity.errors.TAX_ID_INVALID' });
    expect(saveProblemOf(refused(422, 'VALIDATION_FAILED', 'ID_NUMBER_INVALID'))).toEqual({ kind: 'field', field: 'idNumber', key: 'hosted.taxIdentity.errors.ID_NUMBER_INVALID' });
  });

  it('asks to reload on a version mismatch, and says "not saved" for anything else', () => {
    expect(saveProblemOf(refused(409, 'CONFLICT', 'VERSION_MISMATCH'))).toEqual({ kind: 'conflict' });
    expect(saveProblemOf(new ApiError(500, 'INTERNAL_ERROR' as never, 'x'))).toEqual({ kind: 'banner' });
    expect(saveProblemOf(new Error('offline'))).toEqual({ kind: 'banner' });
  });
});

describe('the Home prompt', () => {
  const business = (state: 'MISSING' | 'LATER' | 'ANSWERED', owned = true) => ({ ...profile({ id: 'p1', type: 'BUSINESS', owned }), taxIdentityState: state });
  const withFlag = (p: ReturnType<typeof business>, on = true) => ({ ...meOf([p]), user: { ...meOf([p]).user, features: on ? ['client_identity'] : [] } });

  it('is due only for an owned business profile still MISSING, on a server with the flag', () => {
    const p = business('MISSING');
    expect(typePromptDue(withFlag(p), p)).toBe(true);
    expect(typePromptDue(withFlag(p, false), p)).toBe(false);
    for (const state of ['LATER', 'ANSWERED'] as const) {
      const q = business(state);
      expect(typePromptDue(withFlag(q), q)).toBe(false);
    }
    const shared = business('MISSING', false);
    expect(typePromptDue(withFlag(shared), shared)).toBe(false);
    const personal = { ...profile({ id: 'p2', type: 'PERSONAL', owned: true }) };
    expect(typePromptDue(withFlag(business('MISSING')), personal)).toBe(false);
  });
});

describe('a business as the server counts it', () => {
  const meWith = (features: string[]): Me => ({ user: { id: 'u1', features }, clients: [], profiles: [] }) as unknown as Me;
  const on = meWith(['client_identity', 'one_business_identity']);
  const typed = profile({ type: 'BUSINESS', business: true, owned: true });
  // A firm Malafat syncs: no owner, so no type (the type column is tied to the owner), and the server still says business.
  const malafatFirm = profile({ type: null, business: true, owned: true, managedInMalafat: true, role: 'OWNER' });
  const personal = profile({ type: 'PERSONAL', business: false, owned: true });
  const builtIn = profile({ type: null, business: false, isPersonalDefault: true, owned: true });

  it('is a typed Business, or an owner-less firm the server calls a business', () => {
    expect(isBusinessProfile(typed)).toBe(true);
    expect(isBusinessProfile(malafatFirm)).toBe(true);
    expect(isBusinessProfile(personal)).toBe(false);
    expect(isBusinessProfile(builtIn)).toBe(false);
    expect(isBusinessProfile(null)).toBe(false);
  });

  it('opens Business details, the address and the tax answers on the firm, as on a typed business', () => {
    for (const rule of [businessDetailsOpen, businessAddressOpen, taxIdentityApplies]) {
      expect(rule(on, typed)).toBe(true);
      expect(rule(on, malafatFirm)).toBe(true);
      expect(rule(on, personal)).toBe(false);
      expect(rule(on, builtIn)).toBe(false);
    }
  });

  it('stays closed on the firm while the server does not hold the routes', () => {
    const off = meWith([]);
    expect(businessDetailsOpen(off, malafatFirm)).toBe(false);
    expect(taxIdentityApplies(off, malafatFirm)).toBe(false);
  });
});
