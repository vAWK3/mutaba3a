import { describe, expect, it } from 'vitest';
import { returnFactsText } from '../returnFacts';

describe('returnFactsText (MUT-2216)', () => {
  const fee = (a: string) => `Fee ${a}`;
  it('reads reason, day and fee in order, leaving out what is missing', () => {
    const all = { returnedOn: '2026-12-05', returnReason: { ar: 'a', en: 'Insufficient funds', he: 'h' }, returnReasonNote: null, bankFee: { amount: '28.50', currency: 'ILS' } };
    const text = returnFactsText(all, 'en', fee);
    expect(text.startsWith('Insufficient funds · ')).toBe(true);
    expect(text).toContain('28.50');
    expect(returnFactsText({ ...all, bankFee: null, returnedOn: null }, 'en', fee)).toBe('Insufficient funds');
  });
  it('OTHER shows the person’s words; nothing recorded is empty', () => {
    expect(returnFactsText({ returnedOn: null, returnReason: null, returnReasonNote: 'Account closed', bankFee: null }, 'en', fee)).toBe('Account closed');
    expect(returnFactsText({ returnedOn: null, returnReason: null, returnReasonNote: null, bankFee: null }, 'en', fee)).toBe('');
  });
});
