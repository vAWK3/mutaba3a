import { describe, expect, it } from 'vitest';
import type { ChequeRead, PaymentAccount } from '../../../api/client';
import { amountDiffers, amountLeft, checkExpenseCheque, draftFromRead, emptyDraft, nextDraft, matchOwnAccount, newAccountBody, payeeDiffers, samePayee, toBillCheques, toIssuedInput, type ChequeDraft } from '../chequeForm';

/** MUT-1424: the rules of a cheque the business pays with (pure). */

const READ: ChequeRead = {
  readId: '11111111-1111-4111-8111-111111111111',
  imageFileId: '22222222-2222-4222-8222-222222222222',
  fields: { number: '004812', bankCode: '10', branch: '912', account: '165521', amount: '4860.00', currency: 'ILS', date: '2026-12-15', payeeName: 'Ramallah Print House', drawerName: 'My Firm' },
  confidence: { number: 0.99, bankCode: 0.98, branch: 0.97, account: 0.96, amount: 0.95, date: 0.93, drawerName: 0.9, payeeName: 0.5 },
  aiRead: false,
  notCheque: false,
  direction: 'ISSUED',
  directionConfidence: 0.9,
  paymentAccountId: '33333333-3333-4333-8333-333333333333',
  match: { customerId: null, receivableId: null },
};

const typed = (over: Partial<ChequeDraft>): ChequeDraft => ({ ...emptyDraft('k'), number: '1', bankCode: '10', branch: '912', account: '165521', maturityOn: '2026-12-15', amount: '100.00', ...over });

describe('draftFromRead on the issued side', () => {
  it('puts the payee where a received cheque puts the drawer, with the payee field\'s own confidence', () => {
    const draft = draftFromRead(READ, 'k1', null, 'ISSUED');
    expect(draft.drawerName).toBe('Ramallah Print House');
    expect(draft.unsure).toContain('drawerName');
    expect(draft.paymentAccountId).toBe('33333333-3333-4333-8333-333333333333');
  });
});

describe('toIssuedInput', () => {
  it('sends the name as payeeName, never drawerName', () => {
    const input = toIssuedInput(typed({ drawerName: ' Acme ' }));
    expect(input.payeeName).toBe('Acme');
    expect('drawerName' in input).toBe(false);
  });
});

describe('toBillCheques', () => {
  it('gives each cheque its own canonical amount, in order', () => {
    const body = toBillCheques([typed({ key: 'a', number: '1', amount: '40' }), typed({ key: 'b', number: '2', amount: '60.5' })], 'ILS');
    expect(body.map((c) => [c.number, c.amount])).toEqual([['1', '40.00'], ['2', '60.50']]);
  });
});

describe('nextDraft for an issued cheque', () => {
  it('keeps account and payee, number +1, due +1 month, and takes the amount it is given', () => {
    const next = nextDraft(typed({ number: '004812', maturityOn: '2026-12-15', drawerName: 'Acme' }), 'k2', '40.00');
    expect([next.number, next.maturityOn, next.drawerName, next.amount, next.account]).toEqual(['004813', '2027-01-15', 'Acme', '40.00', '165521']);
  });
});

describe('amountLeft', () => {
  it('is what is left after the cheques so far, or null when nothing is', () => {
    expect(amountLeft('100.00', [typed({ amount: '40' })], 'ILS')).toBe('60.00');
    expect(amountLeft('100.00', [typed({ amount: '100' })], 'ILS')).toBeNull();
    expect(amountLeft('100.00', [], 'ILS')).toBe('100.00');
  });
});

describe('differences warn, they are not errors', () => {
  it('names the amount the cheque says only when it was read and differs', () => {
    const read = draftFromRead(READ, 'k', null, 'ISSUED');
    expect(amountDiffers(read, '4680.00', 'ILS')).toBe('4860.00');
    expect(amountDiffers(read, '4860', 'ILS')).toBeNull();
    expect(amountDiffers(typed({ amount: '5' }), '4680', 'ILS')).toBeNull();
  });
  it('names the payee only when it was read and is not the supplier under another spelling', () => {
    const read = draftFromRead(READ, 'k', null, 'ISSUED');
    expect(payeeDiffers(read, 'Acme Ltd')).toBe('Ramallah Print House');
    expect(payeeDiffers(read, 'ramallah print house')).toBeNull();
    expect(samePayee('Acme', 'Acme Ltd.')).toBe(true);
  });
});

describe('own bank account (MUT-1827)', () => {
  const account = (over: Partial<PaymentAccount>): PaymentAccount => ({ id: 'a1', kind: 'BANK', tail: '6552', bankCode: '10', label: null, ...over }) as PaymentAccount;
  it('matches the reader\'s account, else the same bank and last four digits', () => {
    expect(matchOwnAccount([account({ id: 'x', tail: '0000' })], typed({ paymentAccountId: 'x' }))?.id).toBe('x');
    expect(matchOwnAccount([account({ tail: '5521' })], typed({ account: '16-5521' }))?.id).toBe('a1');
    expect(matchOwnAccount([account({ tail: '5521', bankCode: '12' })], typed({ account: '165521' }))).toBeUndefined();
    expect(matchOwnAccount([account({ kind: 'CARD', tail: '5521' })], typed({ account: '165521' }))).toBeUndefined();
    expect(matchOwnAccount(undefined, typed({}))).toBeUndefined();
  });
  it('a new account is the last four digits and the bank, never the number', () => {
    expect(newAccountBody(typed({ account: '16-5521', bankCode: '010' }))).toEqual({ kind: 'BANK', tail: '5521', bankCode: '010' });
    expect(newAccountBody(typed({ account: '165521', bankCode: 'x' }))).toEqual({ kind: 'BANK', tail: '5521' });
    expect(newAccountBody(typed({ account: '12' }))).toBeNull();
  });
  it('keeps the payee as read for the own-cheque card', () => {
    expect(draftFromRead(READ, 'k1', null, 'RECEIVED').payee).toBe('Ramallah Print House');
  });
});

describe('checkExpenseCheque', () => {
  it('needs one cheque, its fields right, and the expense amount', () => {
    expect(checkExpenseCheque([], 'ILS', '100', '2026-12-12').block).toBe('hosted.cheques.errors.none');
    expect(checkExpenseCheque([typed({ number: 'x' })], 'ILS', '100', '2026-12-12').errors.k?.number).toBeDefined();
    expect(checkExpenseCheque([typed({ amount: '90' })], 'ILS', '100', '2026-12-12').block).toBe('hosted.cheques.errors.sumMismatch');
    const ok = checkExpenseCheque([typed({ amount: '100', drawerName: 'Acme' })], 'ILS', '100', '2026-12-12');
    expect(ok.cheque?.payeeName).toBe('Acme');
  });
});
