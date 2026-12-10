import { describe, expect, it } from 'vitest';
import { parseLegacyBankText } from '../legacyBankText';

describe('parseLegacyBankText (MUT-1578)', () => {
  it('reads bank, branch and account from the usual dashed shape', () => {
    expect(parseLegacyBankText('בנק הפועלים 12-532-284417')).toMatchObject({ bankCode: '12', branchCode: '532', accountNumber: '284417' });
  });

  it('reads labelled lines in Arabic and English', () => {
    expect(parseLegacyBankText('بنك 10\nفرع 610\nحساب 554417')).toMatchObject({ bankCode: '10', branchCode: '610', accountNumber: '554417' });
    expect(parseLegacyBankText('Bank 12, Branch 532, Account 284417')).toMatchObject({ bankCode: '12', branchCode: '532', accountNumber: '284417' });
  });

  it('takes an Israeli IBAN apart from the rest', () => {
    expect(parseLegacyBankText('IL62 0108 0000 0009 9999 999').iban).toBe('IL620108000000099999999');
  });

  it('returns blanks for text it cannot read, and never guesses', () => {
    expect(parseLegacyBankText('Pay by cheque please')).toEqual({ bankCode: '', branchCode: '', accountNumber: '', iban: '' });
  });
});
