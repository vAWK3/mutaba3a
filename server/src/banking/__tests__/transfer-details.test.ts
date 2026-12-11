import { describe, expect, it } from 'vitest';
import { ISRAELI_BANKS, israeliBankByCode } from '../israeli-banks.js';
import { ibanValid, ilIbanParts, normalizeIban, printable, tailOf, validateTransferDetails } from '../transfer-details.js';

/** MUT-1606 (ADR-488): the business's printed receiving account, the pure checks shared by the server, local mode and the portal. */

const IL_IBAN = 'IL720125320000000284417'; // Hapoalim 12, branch 532, account 284417
const PS_IBAN = 'PS14PALS000000000123456789012';

describe('ibanValid (ISO 13616)', () => {
  it.each([IL_IBAN, PS_IBAN, 'GB82WEST12345698765432', 'DE89370400440532013000', 'IL72 0125 3200 0000 0284 417'])('accepts %s', (iban) => {
    expect(ibanValid(iban)).toBe(true);
  });

  it.each([
    ['wrong check digits', 'IL730125320000000284417'],
    ['an IL IBAN one digit short', 'IL72012532000000028441'],
    ['a PS IBAN of the wrong length', 'PS14PALS00000000012345678901'],
    ['no country', '72012532000000028441700'],
    ['too long', `GB82${'1'.repeat(31)}`],
  ])('refuses %s', (_why, iban) => {
    expect(ibanValid(iban)).toBe(false);
  });

  it('normalizes spaces and case', () => {
    expect(normalizeIban(' il72 0125 3200 0000 0284 417 ')).toBe(IL_IBAN);
    expect(normalizeIban('  ')).toBeNull();
  });
});

describe('ilIbanParts', () => {
  it('reads bank, branch and account of an Israeli IBAN', () => {
    expect(ilIbanParts(IL_IBAN)).toEqual({ bankCode: '12', branchCode: '532', accountNumber: '284417' });
  });
  it('is null for any other country', () => {
    expect(ilIbanParts(PS_IBAN)).toBeNull();
  });
});

describe('validateTransferDetails', () => {
  it('accepts Israeli details and stores the branch as 3 digits', () => {
    const check = validateTransferDetails({ bankCode: '12', branchCode: '68', accountNumber: '284-417', holderName: ' Rana Saleh ', iban: null });
    expect(check).toEqual({ ok: true, value: { bankCode: '12', bankName: null, branchCode: '068', accountNumber: '284417', holderName: 'Rana Saleh', iban: null } });
  });

  it('accepts a bank outside the list by name, with a longer account', () => {
    const check = validateTransferDetails({ bankName: 'Bank of Palestine', branchCode: '4501', accountNumber: '12345678901234', iban: PS_IBAN });
    expect(check.ok).toBe(true);
  });

  it.each([
    ['an Israeli branch of 4 digits', { bankCode: '12', branchCode: '5320', accountNumber: '284417' }, 'branchCode'],
    ['an Israeli account of 10 digits', { bankCode: '12', branchCode: '532', accountNumber: '1234567890' }, 'accountNumber'],
    ['an account of 3 digits', { bankName: 'Bank of Palestine', accountNumber: '123' }, 'accountNumber'],
    ['letters in the account', { bankCode: '12', accountNumber: '28441A' }, 'accountNumber'],
    ['a branch of 5 digits abroad', { bankName: 'Arab Bank', branchCode: '12345', accountNumber: '123456' }, 'branchCode'],
  ])('refuses %s (BANK_DETAILS_INVALID)', (_why, input, field) => {
    expect(validateTransferDetails(input)).toEqual({ ok: false, reason: 'BANK_DETAILS_INVALID', field });
  });

  it('refuses a broken IBAN (IBAN_INVALID)', () => {
    expect(validateTransferDetails({ bankCode: '12', iban: 'IL730125320000000284417' })).toEqual({ ok: false, reason: 'IBAN_INVALID', field: 'iban' });
  });

  it.each([
    ['another bank', { bankCode: '10', branchCode: '532', accountNumber: '284417' }],
    ['another branch', { bankCode: '12', branchCode: '533', accountNumber: '284417' }],
    ['another account', { bankCode: '12', branchCode: '532', accountNumber: '284418' }],
  ])('refuses an Israeli IBAN naming %s (IBAN_MISMATCH)', (_why, fields) => {
    expect(validateTransferDetails({ ...fields, iban: IL_IBAN })).toEqual({ ok: false, reason: 'IBAN_MISMATCH', field: 'iban' });
  });

  it('accepts an Israeli IBAN matching the fields, leading zeros aside', () => {
    expect(validateTransferDetails({ bankCode: '012', branchCode: '532', accountNumber: '00284417', iban: IL_IBAN }).ok).toBe(true);
  });

  it('refuses names over their limits (FIELD_TOO_LONG)', () => {
    expect(validateTransferDetails({ bankName: 'x'.repeat(61) })).toEqual({ ok: false, reason: 'FIELD_TOO_LONG', field: 'bankName' });
    expect(validateTransferDetails({ holderName: 'x'.repeat(81) })).toEqual({ ok: false, reason: 'FIELD_TOO_LONG', field: 'holderName' });
  });

  it('never echoes a value in a refusal', () => {
    expect(JSON.stringify(validateTransferDetails({ bankCode: '12', accountNumber: '9876543210' }))).not.toContain('9876543210');
  });
});

describe('printable and tailOf', () => {
  it('needs an account number and a bank', () => {
    expect(printable({ bankCode: '12', bankName: null, accountNumber: '284417' })).toBe(true);
    expect(printable({ bankCode: null, bankName: 'Bank of Palestine', accountNumber: '284417' })).toBe(true);
    expect(printable({ bankCode: null, bankName: null, accountNumber: '284417' })).toBe(false);
    expect(printable({ bankCode: '12', bankName: null, accountNumber: null })).toBe(false);
  });
  it('the tail is the last 4 digits', () => {
    expect(tailOf('284417')).toBe('4417');
  });
});

describe('Israeli bank list', () => {
  it('finds a bank by code, with or without leading zeros', () => {
    expect(israeliBankByCode('12')?.names.en).toBe('Bank Hapoalim');
    expect(israeliBankByCode('012')?.code).toBe('12');
    expect(israeliBankByCode('4')?.code).toBe('04');
    expect(israeliBankByCode('99')).toBeNull();
    expect(israeliBankByCode('abc')).toBeNull();
  });
  it('has unique two-digit codes and every name in Arabic, English and Hebrew', () => {
    expect(new Set(ISRAELI_BANKS.map((b) => b.code)).size).toBe(ISRAELI_BANKS.length);
    for (const bank of ISRAELI_BANKS) {
      expect(bank.code).toMatch(/^\d{2}$/);
      expect(bank.names.ar && bank.names.en && bank.names.he).toBeTruthy();
    }
  });
});
