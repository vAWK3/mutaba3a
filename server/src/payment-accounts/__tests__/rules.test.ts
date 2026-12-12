import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { accountKindFor, assertAccountFits, namedAccountKindFor, checkedBankCode, checkedIssuer, checkedLabel, checkedTail, looksLikeAccountNumber, statementAccountKind } from '../rules.js';

/** MUT-1472 (ADR-482): last 4 digits only; the kind an account must be for each payment method and use. */
function reasonOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    const e = err as ApiError;
    expect(e.code).toBe('VALIDATION_FAILED');
    // Never echoes what was typed.
    expect(e.message).not.toMatch(/\d{4}/);
    return (e.details as { reason: string }).reason;
  }
  return undefined;
}

describe('looksLikeAccountNumber', () => {
  it('finds 5+ digits in a row, ignoring spaces, dashes and dots', () => {
    expect(looksLikeAccountNumber('4580 1234 5678 9012')).toBe(true);
    expect(looksLikeAccountNumber('12-345')).toBe(true);
    expect(looksLikeAccountNumber('10.800.123456')).toBe(true);
    expect(looksLikeAccountNumber('Isracard business')).toBe(false);
    expect(looksLikeAccountNumber('Leumi 2024')).toBe(false);
    expect(looksLikeAccountNumber('')).toBe(false);
  });
});

describe('checkedTail', () => {
  it('takes exactly 4 digits, trimmed', () => {
    expect(checkedTail('1234')).toBe('1234');
    expect(checkedTail(' 0042 ')).toBe('0042');
  });
  it('refuses a pasted full number as LOOKS_LIKE_ACCOUNT_NUMBER, anything else as TAIL_INVALID', () => {
    expect(reasonOf(() => checkedTail('4580 1234 5678 9012'))).toBe('LOOKS_LIKE_ACCOUNT_NUMBER');
    expect(reasonOf(() => checkedTail('12345'))).toBe('LOOKS_LIKE_ACCOUNT_NUMBER');
    expect(reasonOf(() => checkedTail('123'))).toBe('TAIL_INVALID');
    expect(reasonOf(() => checkedTail('12a4'))).toBe('TAIL_INVALID');
    expect(reasonOf(() => checkedTail(''))).toBe('TAIL_INVALID');
  });
});

describe('checkedLabel', () => {
  it('trims, and empty is none', () => {
    expect(checkedLabel('  Isracard business ')).toBe('Isracard business');
    expect(checkedLabel('   ')).toBeNull();
    expect(checkedLabel(null)).toBeNull();
    expect(checkedLabel(undefined)).toBeNull();
  });
  it('refuses a label holding an account number, and one over 40 characters', () => {
    expect(reasonOf(() => checkedLabel('Visa 4580 1234 5678 9012'))).toBe('LOOKS_LIKE_ACCOUNT_NUMBER');
    expect(reasonOf(() => checkedLabel('acct 10-800-12345'))).toBe('LOOKS_LIKE_ACCOUNT_NUMBER');
    expect(reasonOf(() => checkedLabel('x'.repeat(41)))).toBe('LABEL_TOO_LONG');
    expect(checkedLabel('x'.repeat(40))).toHaveLength(40);
  });
});

describe('checkedBankCode', () => {
  it('takes 1 to 3 digits on a bank account only', () => {
    expect(checkedBankCode('BANK', '12')).toBe('12');
    expect(checkedBankCode('BANK', '')).toBeNull();
    expect(checkedBankCode('CARD', null)).toBeNull();
    expect(reasonOf(() => checkedBankCode('CARD', '12'))).toBe('BANK_CODE_ONLY_FOR_BANK');
    expect(reasonOf(() => checkedBankCode('BANK', '1234'))).toBe('BANK_CODE_INVALID');
  });
});

describe('accountKindFor', () => {
  it('expenses and bill payments: a card names a card, a transfer a bank account; cash and cheque none', () => {
    for (const use of ['expense', 'billPayment'] as const) {
      expect(accountKindFor(use, 'CARD')).toBe('CARD');
      expect(accountKindFor(use, 'BANK')).toBe('BANK');
      expect(accountKindFor(use, 'CASH')).toBeNull();
      expect(accountKindFor(use, 'CHEQUE')).toBeNull();
      expect(accountKindFor(use, null)).toBeNull();
    }
  });
  it('income: card income settles into a bank account', () => {
    expect(accountKindFor('income', 'CARD')).toBe('BANK');
    expect(accountKindFor('income', 'BANK')).toBe('BANK');
    expect(accountKindFor('income', 'CASH')).toBeNull();
  });
});

describe('namedAccountKindFor (MUT-1827)', () => {
  it('a cheque the business pays with names the bank account it is drawn on; income cheques take none', () => {
    expect(namedAccountKindFor('expense', 'CHEQUE')).toBe('BANK');
    expect(namedAccountKindFor('billPayment', 'CHEQUE')).toBe('BANK');
    expect(namedAccountKindFor('income', 'CHEQUE')).toBeNull();
    expect(namedAccountKindFor('expense', 'CARD')).toBe('CARD');
  });
});

describe('assertAccountFits', () => {
  const card = { kind: 'CARD' as const, archivedAt: null };
  const bank = { kind: 'BANK' as const, archivedAt: null };
  it('passes a matching live account', () => {
    expect(() => assertAccountFits('expense', 'CARD', card)).not.toThrow();
    expect(() => assertAccountFits('billPayment', 'BANK', bank)).not.toThrow();
    expect(() => assertAccountFits('income', 'CARD', bank)).not.toThrow();
    expect(() => assertAccountFits('billPayment', 'CHEQUE', bank)).not.toThrow();
    expect(() => assertAccountFits('expense', 'CHEQUE', bank)).not.toThrow();
  });
  it('refuses a kind that does not match, or a method that takes none', () => {
    expect(reasonOf(() => assertAccountFits('expense', 'CARD', bank))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(reasonOf(() => assertAccountFits('income', 'CARD', card))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(reasonOf(() => assertAccountFits('expense', 'CASH', card))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(reasonOf(() => assertAccountFits('expense', null, card))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(reasonOf(() => assertAccountFits('expense', 'CHEQUE', card))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(reasonOf(() => assertAccountFits('income', 'CHEQUE', bank))).toBe('ACCOUNT_KIND_MISMATCH');
  });
  it('refuses an archived account', () => {
    expect(reasonOf(() => assertAccountFits('expense', 'CARD', { kind: 'CARD', archivedAt: new Date() }))).toBe('ACCOUNT_ARCHIVED');
  });
});

describe('statementAccountKind', () => {
  it('maps the reading kind', () => {
    expect(statementAccountKind('card')).toBe('CARD');
    expect(statementAccountKind('bank')).toBe('BANK');
    expect(statementAccountKind('unknown')).toBeNull();
  });
});

/** MUT-1639 (ADR-501): who issued a card. */
describe('checkedIssuer', () => {
  it('trims, empty is none, and a card takes one', () => {
    expect(checkedIssuer('CARD', '  Isracard ')).toBe('Isracard');
    expect(checkedIssuer('CARD', '  ')).toBeNull();
    expect(checkedIssuer('CARD', undefined)).toBeNull();
    expect(checkedIssuer('BANK', null)).toBeNull();
  });
  it('refuses a bank account issuer, a number and an overlong name', () => {
    expect(reasonOf(() => checkedIssuer('BANK', 'Isracard'))).toBe('ISSUER_ONLY_FOR_CARD');
    expect(reasonOf(() => checkedIssuer('CARD', '4580 1234 5678 9012'))).toBe('LOOKS_LIKE_ACCOUNT_NUMBER');
    expect(reasonOf(() => checkedIssuer('CARD', 'x'.repeat(41)))).toBe('ISSUER_TOO_LONG');
  });
});
