import { describe, expect, it } from 'vitest';
import type { PaymentAccount } from '../../api/client';
import { mayManageAccounts, updatePaymentAccountId, accountFormError, accountKindOf, accountRefusalField, incomeAccountKind, livePaymentAccounts, looksLikeAccountNumber, preselectAccount } from '../paymentAccountRules';

const account = (over: Partial<PaymentAccount>): PaymentAccount => ({ id: 'a', kind: 'CARD', label: null, tail: '4417', bankCode: null, currency: 'ILS', isDefault: false, archived: false, version: 1, createdAt: '', updatedAt: '', ...over });

describe('payment account rules (MUT-1473)', () => {
  it('takes the account kind from the answer: Card a card, Bank transfer a bank, nothing else', () => {
    expect(accountKindOf('CARD')).toBe('CARD');
    expect(accountKindOf('BANK')).toBe('BANK');
    expect(accountKindOf('CASH')).toBeNull();
    expect(accountKindOf('CHEQUE')).toBeNull();
    expect(accountKindOf(null)).toBeNull();
  });

  it('settles card and bank income into a bank account', () => {
    expect(incomeAccountKind('CARD')).toBe('BANK');
    expect(incomeAccountKind('BANK')).toBe('BANK');
    expect(incomeAccountKind('CASH')).toBeNull();
  });

  it('keeps the live accounts of one kind', () => {
    const list = [account({ id: '1' }), account({ id: '2', archived: true }), account({ id: '3', kind: 'BANK' })];
    expect(livePaymentAccounts(list, 'CARD').map((a) => a.id)).toEqual(['1']);
    expect(livePaymentAccounts(undefined, 'CARD')).toEqual([]);
  });

  it('pre-selects the vendor’s last, else the default, else the only one, else none', () => {
    const a = account({ id: 'a' });
    const b = account({ id: 'b', isDefault: true });
    expect(preselectAccount([a, b], 'a')).toEqual({ account: a, source: 'vendor' });
    expect(preselectAccount([a, b], 'gone')).toEqual({ account: b, source: 'default' });
    expect(preselectAccount([a], null)).toEqual({ account: a, source: 'only' });
    expect(preselectAccount([a, account({ id: 'c' })], null)).toEqual({ account: null, source: 'none' });
    expect(preselectAccount([], 'a')).toEqual({ account: null, source: 'none' });
  });

  it('refuses a name that looks like an account number, as the server does', () => {
    expect(looksLikeAccountNumber('Isracard business')).toBe(false);
    expect(looksLikeAccountNumber('Card 4417')).toBe(false);
    expect(looksLikeAccountNumber('12345')).toBe(true);
    expect(looksLikeAccountNumber('1234 5678 9012')).toBe(true);
    expect(looksLikeAccountNumber('12-34 5')).toBe(true);
  });

  it('checks the add form: four digits, a name, a bank code', () => {
    const ok = { kind: 'CARD' as const, tail: '4417', label: 'Isracard', bankCode: '' };
    expect(accountFormError(ok)).toBeNull();
    expect(accountFormError({ ...ok, tail: '441' })).toBe('tail');
    expect(accountFormError({ ...ok, tail: '44170' })).toBe('tail');
    expect(accountFormError({ ...ok, label: 'x'.repeat(41) })).toBe('label');
    expect(accountFormError({ ...ok, label: '1234567' })).toBe('labelNumber');
    expect(accountFormError({ ...ok, kind: 'BANK', bankCode: '12' })).toBeNull();
    expect(accountFormError({ ...ok, kind: 'BANK', bankCode: '1234' })).toBe('bankCode');
  });

  it('maps the server’s refusals to a field', () => {
    expect(accountRefusalField('LOOKS_LIKE_ACCOUNT_NUMBER')).toBe('labelNumber');
    expect(accountRefusalField('DUPLICATE_ACCOUNT')).toBe('duplicate');
    expect(accountRefusalField('BANK_CODE_INVALID')).toBe('bankCode');
    expect(accountRefusalField('SOMETHING')).toBe('generic');
  });

  it('lets owners and bookkeepers manage accounts, not submitters', () => {
    expect(mayManageAccounts({ role: 'OWNER' })).toBe(true);
    expect(mayManageAccounts({ role: 'BOOKKEEPER' })).toBe(true);
    expect(mayManageAccounts({ role: null, owned: true })).toBe(true);
    expect(mayManageAccounts({ role: 'SUBMITTER' })).toBe(false);
    expect(mayManageAccounts({ role: null, owned: false })).toBe(false);
  });

  it('sends an account on an edit only for Card or Bank transfer and only when it changed', () => {
    expect(updatePaymentAccountId({ paymentAccountId: 'a' }, 'CARD', 'a')).toEqual({});
    expect(updatePaymentAccountId({ paymentAccountId: 'a' }, 'CARD', 'b')).toEqual({ paymentAccountId: 'b' });
    expect(updatePaymentAccountId({ paymentAccountId: 'a' }, 'BANK', '')).toEqual({ paymentAccountId: null });
    expect(updatePaymentAccountId({ paymentAccountId: 'a' }, 'CASH', 'b')).toEqual({});
    expect(updatePaymentAccountId({}, 'CARD', '')).toEqual({});
  });
});
