import { describe, expect, it } from 'vitest';
import type { ChequeRead } from '../../../api/client';
import { anyOtherBank, anyPostDated, bankNameOfCode, isUnlistedBank, chequeReadGap, chequeReasonKey, chequesTotal, draftErrors, draftFromRead, emptyDraft, fieldsEdited, fieldsRead, fillFromReread, hasErrors, isSameCheque, nextDraft, nextMonth, nextNumber, toBundleRequest, toChequeInput, withField } from '../chequeForm';

/** MUT-1415 (AC2, AC4, AC8): the cheque block's pure rules. */

const READ: ChequeRead = {
  readId: '11111111-1111-4111-8111-111111111111',
  imageFileId: '22222222-2222-4222-8222-222222222222',
  fields: { number: '004812', bankCode: '10', branch: '912', account: '165521', amount: '4680.00', currency: 'ILS', date: '2026-12-15', payeeName: null, drawerName: 'Rami Haddad' },
  confidence: { number: 0.99, bankCode: 0.98, branch: 0.7, account: 0.96, amount: 0.95, date: 0.93, drawerName: 0.9 },
  aiRead: false,
  notCheque: false,
  direction: 'RECEIVED',
  directionConfidence: 0.1,
  paymentAccountId: null,
  match: { customerId: null, receivableId: null },
};

describe('draftFromRead', () => {
  it('fills what was read, marks it read, and opens only the unsure field (Check this)', () => {
    const draft = draftFromRead(READ, 'k1', 'blob:x');
    expect(draft).toMatchObject({ number: '004812', bankCode: '10', branch: '912', maturityOn: '2026-12-15', amount: '4680.00', source: 'scan', readId: READ.readId, imageFileId: READ.imageFileId, own: false, failed: false });
    expect(draft.unsure).toEqual(['branch']);
    expect(draft.read).toContain('number');
  });

  it('a field the reader missed is unsure too, and stays empty', () => {
    const draft = draftFromRead({ ...READ, fields: { ...READ.fields, account: null }, confidence: { ...READ.confidence, account: undefined } }, 'k1', null);
    expect(draft.account).toBe('');
    expect(draft.unsure).toContain('account');
    expect(draft.read).not.toContain('account');
  });

  it('the business’s own cheque (C10) is flagged with its account tail', () => {
    const draft = draftFromRead({ ...READ, direction: 'ISSUED' }, 'k1', null);
    expect(draft.own).toBe(true);
    expect(draft.ownAccount).toBe('5521');
  });
});

describe('editing', () => {
  it('a changed read field counts as edited and stops being unsure', () => {
    const draft = withField(draftFromRead(READ, 'k1', null), 'branch', '600');
    expect(draft.branch).toBe('600');
    expect(draft.unsure).toEqual([]);
    expect(draft.edited).toEqual(['branch']);
    expect(fieldsRead([draft])).toBe(draft.read.length);
    expect(fieldsEdited([draft])).toBe(1);
  });

  it('typing into a field the reader never filled is not an edit of a read', () => {
    expect(withField(emptyDraft('k'), 'number', '1').edited).toEqual([]);
  });
});

describe('+ Next cheque', () => {
  it('number +1 in the same width, due +1 month, bank, branch, account and drawer copied, amount carried', () => {
    const next = nextDraft({ ...draftFromRead(READ, 'k1', null), photoUrl: 'blob:x' }, 'k2');
    expect(next).toMatchObject({ number: '004813', bankCode: '10', branch: '912', account: '165521', drawerName: 'Rami Haddad', maturityOn: '2027-01-15', amount: '4680.00', source: 'manual', photoUrl: null, imageFileId: null, readId: null });
  });
  it('nextNumber keeps a non-number as it is', () => {
    expect(nextNumber('999')).toBe('1000');
    expect(nextNumber('0009')).toBe('0010');
    expect(nextNumber('A1')).toBe('A1');
  });
  it('nextMonth clamps to the last day of a shorter month and rolls the year', () => {
    expect(nextMonth('2026-01-31')).toBe('2026-02-28');
    expect(nextMonth('2026-12-15')).toBe('2027-01-15');
    expect(nextMonth('nope')).toBe('nope');
  });
});

describe('draftErrors', () => {
  const good = { ...emptyDraft('k'), number: '4812', bankCode: '12', branch: '600', account: '123456', maturityOn: '2026-12-20', amount: '100' };
  it('a complete cheque has no errors', () => {
    expect(hasErrors(draftErrors(good, 'ILS', '2026-12-08'))).toBe(false);
  });
  it('names each field the server would refuse', () => {
    const errors = draftErrors({ ...emptyDraft('k'), number: '12345678901', bankCode: '1234', branch: '123456', account: 'abc', maturityOn: 'x', amount: '' }, 'ILS', '2026-12-08');
    expect(Object.keys(errors).sort()).toEqual(['account', 'amount', 'bankCode', 'branch', 'maturityOn', 'number']);
  });
  it('spaces and dashes in a number are dropped, as the server does', () => {
    expect(draftErrors({ ...good, number: '48-12', account: '123 456' }, 'ILS', '2026-12-08')).toEqual({});
  });
  it('the due date is within six months before and three years after the day handed over', () => {
    expect(draftErrors({ ...good, maturityOn: '2026-05-01' }, 'ILS', '2026-12-08').maturityOn).toBeDefined();
    expect(draftErrors({ ...good, maturityOn: '2026-06-10' }, 'ILS', '2026-12-08').maturityOn).toBeUndefined();
    expect(draftErrors({ ...good, maturityOn: '2030-01-01' }, 'ILS', '2026-12-08').maturityOn).toBeDefined();
  });
});

describe('requests', () => {
  const a = { ...emptyDraft('a'), number: '1', bankCode: '12', branch: '600', account: '123-456', maturityOn: '2026-12-20', amount: '100.50', drawerName: ' Rami ', imageFileId: 'img', readId: 'rd' };
  const b = { ...a, key: 'b', number: '2', maturityOn: '2027-01-20', amount: '99.50', drawerName: '', imageFileId: null, readId: null };
  it('a cheque is digits only, blanks left out', () => {
    expect(toChequeInput(a)).toEqual({ number: '1', bankCode: '12', branch: '600', account: '123456', maturityOn: '2026-12-20', drawerName: 'Rami', imageFileId: 'img', readId: 'rd' });
    expect(toChequeInput(b)).not.toHaveProperty('drawerName');
    expect(toChequeInput(b)).not.toHaveProperty('imageFileId');
  });
  it('the total and the bundle carry each cheque’s own amount', () => {
    expect(chequesTotal([a, b], 'ILS')).toBe('200.00');
    expect(chequesTotal([a, { ...b, amount: '' }], 'ILS')).toBeNull();
    expect(chequesTotal([], 'ILS')).toBeNull();
    const request = toBundleRequest([a, b], 'ILS', 'cust', '2026-12-08', ['recv']);
    expect(request).toMatchObject({ customerId: 'cust', currency: 'ILS', receivedOn: '2026-12-08', receivableIds: ['recv'] });
    expect(request.cheques.map((c) => c.amount)).toEqual(['100.50', '99.50']);
    expect(toBundleRequest([a], 'ILS', 'cust', '2026-12-08')).not.toHaveProperty('receivableIds');
  });
  it('post-dated when any is dated after the day handed over', () => {
    expect(anyPostDated([a], '2026-12-08')).toBe(true);
    expect(anyPostDated([a], '2026-12-20')).toBe(false);
  });
});

describe('helpers', () => {
  it('names a listed bank in the language, and none for a code the list lacks', () => {
    expect(bankNameOfCode('12', 'en')).toBe('Bank Hapoalim');
    expect(bankNameOfCode('012', 'he')).toBe('בנק הפועלים');
    expect(bankNameOfCode('999', 'en')).toBeNull();
    expect(bankNameOfCode('', 'en')).toBeNull();
  });
  it('the same cheque is bank, branch, number and account, ignoring leading zeros and spaces', () => {
    const draft = { ...emptyDraft('k'), bankCode: '12', branch: '600', number: '004812', account: '123 456' };
    expect(isSameCheque(draft, { bankCode: '12', branch: '600', number: '4812', account: '123456' })).toBe(true);
    expect(isSameCheque(draft, { bankCode: '12', branch: '600', number: '4812', account: '999' })).toBe(false);
  });
  it('maps the server’s cheque reasons to a copy key and ignores any other', () => {
    expect(chequeReasonKey('MATURITY_INVALID')).toBe('hosted.cheques.errors.maturity');
    expect(chequeReasonKey('AMOUNT_INVALID')).toBeNull();
    expect(chequeReasonKey(undefined)).toBeNull();
  });
});

describe('MUT-1825: Other bank', () => {
  it('a code outside the Israeli list takes a typed name; a listed one does not', () => {
    expect(isUnlistedBank('93')).toBe(true);
    expect(isUnlistedBank('12')).toBe(false);
    expect(isUnlistedBank('')).toBe(false);
    expect(isUnlistedBank('abc')).toBe(false);
  });

  it('the name goes with the cheque only when typed, and is copied to the next cheque', () => {
    const draft = { ...emptyDraft('k'), number: '1', bankCode: '93', branch: '1', account: '1', maturityOn: '2026-12-20', amount: '5' };
    expect(toChequeInput(draft)).not.toHaveProperty('bankName');
    const named = { ...draft, bankName: '  Bank of Palestine ' };
    expect(toChequeInput(named)).toMatchObject({ bankName: 'Bank of Palestine' });
    expect(nextDraft(named, 'k2').bankName).toBe('  Bank of Palestine ');
    expect(anyOtherBank([draft])).toBe(false);
    expect(anyOtherBank([draft, named])).toBe(true);
  });
});

/** MUT-1647 (b): a photo reading with a gap, and the same photo read again once AI reading is on. */
describe('chequeReadGap and fillFromReread', () => {
  const noNumber = () => draftFromRead({ ...READ, fields: { ...READ.fields, number: null }, confidence: { ...READ.confidence, number: undefined } }, 'k1', null);

  it('a read that left a required field empty has a gap; a full read, a typed line or a failed photo has none', () => {
    expect(chequeReadGap(noNumber())).toBe(true);
    expect(chequeReadGap(draftFromRead(READ, 'k1', null))).toBe(false);
    expect(chequeReadGap(emptyDraft('k2'))).toBe(false);
    expect(chequeReadGap({ ...noNumber(), failed: true })).toBe(false);
    expect(chequeReadGap(withField(noNumber(), 'number', '0004812'))).toBe(false);
  });

  it('fills only what is still empty, marks it read, and keeps what the person changed', () => {
    const current = withField(noNumber(), 'branch', '601');
    const fresh = draftFromRead({ ...READ, fields: { ...READ.fields, branch: '999' } }, 'k1', null);
    const merged = fillFromReread(current, fresh);
    expect(merged.number).toBe(READ.fields.number);
    expect(merged.read).toContain('number');
    expect(merged.branch).toBe('601');
    expect(chequeReadGap(merged)).toBe(false);
  });
});
