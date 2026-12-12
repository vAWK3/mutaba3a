import { describe, expect, it } from 'vitest';
import { classifyDirection, nameSimilarity, type OwnIdentity } from '../direction.js';
import type { ChequeFields } from '../extract.js';

const f = (value: string, confidence = 0.95) => ({ value, confidence });
const OWN: OwnIdentity = { bankAccounts: [{ id: 'acc-1', bankCode: '12', tail: '6789' }], names: ['Haddad Engineering Ltd', 'Haddad Studio'] };
const cheque = (over: ChequeFields): ChequeFields => ({ bankCode: f('12'), branch: f('345'), account: f('123456789'), ...over });

describe('cheque direction (C10)', () => {
  it('the profile’s own bank account is ISSUED, naming the account', () => {
    expect(classifyDirection(cheque({}), OWN)).toMatchObject({ direction: 'ISSUED', paymentAccountId: 'acc-1' });
  });
  it('a customer’s cheque is RECEIVED, even at the same bank', () => {
    expect(classifyDirection(cheque({ account: f('555500001'), drawerName: f('Salem Trading') }), OWN)).toMatchObject({ direction: 'RECEIVED', paymentAccountId: null });
  });
  it('a bank the profile does not use is RECEIVED', () => {
    expect(classifyDirection(cheque({ bankCode: f('20'), account: f('999996789') }), OWN).direction).toBe('RECEIVED');
  });
  it('the drawer’s name alone, as the legal or trade name, is ISSUED', () => {
    expect(classifyDirection({ drawerName: f('Haddad Studio') }, OWN).direction).toBe('ISSUED');
    expect(classifyDirection({ drawerName: f('HADDAD ENGINEERING LTD.') }, OWN).direction).toBe('ISSUED');
  });
  it('a partial name match is UNSORTED, for the triage inbox', () => {
    expect(classifyDirection({ drawerName: f('Haddad Engineering Group') }, OWN).direction).toBe('UNSORTED');
  });
  it('nothing readable to match on is UNSORTED', () => {
    expect(classifyDirection({}, OWN)).toMatchObject({ direction: 'UNSORTED', score: 0 });
  });
  it('the thresholds are data', () => {
    expect(classifyDirection({ drawerName: f('Haddad Engineering Group') }, OWN, { issued: 0.5, received: 0.4 }).direction).toBe('ISSUED');
  });
  it('compares names across scripts of company words', () => {
    expect(nameSimilarity('דוד לוי בע"מ', 'דוד לוי')).toBe(1);
    expect(nameSimilarity('Acme', 'Beta')).toBe(0);
  });
});
