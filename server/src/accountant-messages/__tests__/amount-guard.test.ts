import { describe, expect, it } from 'vitest';
import { hasAmount } from '../amount-guard.js';
import { STARTERS } from '../starters.js';

describe('amount guard (MUT-980)', () => {
  it.each(['Pay ₪500 now', 'Pay 500 ₪', 'owe $20', 'EUR 15', '300 ILS', 'JOD 12', '12 JD', 'عليك 200 شيكل', 'عليك دينار 5', '50 دولار', 'חייב 300 ש״ח', '₪ 1,200'])('refuses %s', (text) => {
    expect(hasAmount(text)).toBe(true);
  });

  it.each(['Send the receipts for October by 15 November.', 'ILS is a code with no number', 'The 2026 report', 'كل عام وأنتم بخير', 'שלום, נא לשלוח קבלות', 'Dinar Studio {{businessName}}'])('allows %s', (text) => {
    expect(hasAmount(text)).toBe(false);
  });

  it('allows every starter, in every language', () => {
    for (const s of STARTERS) for (const l of ['ar', 'en', 'he'] as const) expect(hasAmount(s.bodies[l])).toBe(false);
  });
});
