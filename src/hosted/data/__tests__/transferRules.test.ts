import { describe, expect, it } from 'vitest';
import type { PaymentAccount } from '../../api/client';
import { EMPTY_TRANSFER_FORM, OTHER_BANK, bankLabel, businessDetailsOn, hasTransferErrors, transferAccountsOf, transferFieldOfRefusal, transferFields, transferFormErrors, type TransferForm } from '../transferRules';

const form = (over: Partial<TransferForm> = {}): TransferForm => ({ ...EMPTY_TRANSFER_FORM, bank: '12', branch: '532', account: '284417', holder: 'Rana', ...over });
const account = (over: Partial<PaymentAccount>): PaymentAccount => ({ id: 'a', kind: 'BANK', tail: '4417', archived: false, bankCode: '12', ...over }) as PaymentAccount;

describe('transferFormErrors (MUT-1578)', () => {
  it('passes a complete Israeli account', () => {
    expect(hasTransferErrors(transferFormErrors(form()))).toBe(false);
  });

  it('asks for the bank, branch and account on Continue', () => {
    expect(transferFormErrors(EMPTY_TRANSFER_FORM)).toEqual({ bank: true, branch: true, account: true });
  });

  it('checks only what was typed on a blur', () => {
    expect(transferFormErrors(EMPTY_TRANSFER_FORM, { required: false })).toEqual({});
    expect(transferFormErrors(form({ branch: '53299' }), { required: false })).toEqual({ branch: true });
  });

  it('holds the account to the shared checks: digits, length and IBAN', () => {
    expect(transferFormErrors(form({ account: '12ab' })).account).toBe(true);
    expect(transferFormErrors(form({ iban: 'IL12' })).iban).toBe(true);
  });

  it('wants a typed name for Other bank', () => {
    expect(transferFormErrors(form({ bank: OTHER_BANK })).bankName).toBe(true);
    expect(hasTransferErrors(transferFormErrors(form({ bank: OTHER_BANK, bankName: 'Bank of Palestine' })))).toBe(false);
  });

  it('wants the number to end in the saved account’s last 4 digits', () => {
    expect(transferFormErrors(form({ account: '554417' }), { tail: '4417' }).tail).toBeUndefined();
    expect(transferFormErrors(form({ account: '554418' }), { tail: '4417' }).tail).toBe(true);
  });
});

describe('transferFields', () => {
  it('sends the code for a listed bank and the name for Other bank, never both', () => {
    expect(transferFields(form())).toMatchObject({ bankCode: '12', bankName: null, branchCode: '532', accountNumber: '284417' });
    expect(transferFields(form({ bank: OTHER_BANK, bankName: ' Bank of Palestine ' }))).toMatchObject({ bankCode: null, bankName: 'Bank of Palestine' });
  });
});

describe('reading accounts', () => {
  it('puts the printed account first and drops archived and cards', () => {
    const rows = transferAccountsOf([account({ id: 'b', bankCode: '10' }), account({ id: 'c', kind: 'CARD' }), account({ id: 'd', archived: true }), account({ id: 'p', onDocuments: true })]);
    expect(rows.map((a) => a.id)).toEqual(['p', 'b']);
  });

  it('names a bank short, with its code', () => {
    expect(bankLabel(account({}), 'en')).toBe('Hapoalim 12');
    expect(bankLabel(account({}), 'en', false)).toBe('Hapoalim');
    expect(bankLabel(account({ bankCode: null, bankName: 'Bank of Palestine' }), 'en')).toBe('Bank of Palestine');
  });

  it('maps a 422 to the field it names', () => {
    expect(transferFieldOfRefusal('iban', 'IBAN_MISMATCH')).toBe('iban');
    expect(transferFieldOfRefusal(undefined, 'TAIL_MISMATCH')).toBe('tail');
    expect(transferFieldOfRefusal('branchCode', 'BANK_DETAILS_INVALID')).toBe('branch');
  });

  it('is on only when the server names business_details', () => {
    expect(businessDetailsOn({ user: { features: ['business_details'] } })).toBe(true);
    expect(businessDetailsOn({ user: { features: [] } })).toBe(false);
    expect(businessDetailsOn(null)).toBe(false);
  });
});
