import { describe, expect, it } from 'vitest';
import ar from '../../../lib/i18n/translations/ar/landing.json';
import en from '../../../lib/i18n/translations/en/landing.json';

/**
 * MUT-1204 (ADR-426): the landing speaks from the business owner's seat. Money arriving is "received",
 * a fully collected amount is "settled"; "paid" and "payment" stay only where they are about something else.
 */
type Tree = { [key: string]: string | Tree };

function leaves(tree: Tree, prefix: string): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[`${prefix}${key}`, value] as [string, string]] : leaves(value, `${prefix}${key}.`)
  );
}

/** Keys where the retired words are right: the legal text, the person's own plan, money out, document names. */
const ALLOWED_PREFIXES = ['landing.privacyPolicy.'];
const ALLOWED_KEYS = new Set([
  'landing.chapters.booksCheck.chip', // "On paid plans": the person's own plan
  'landing.chapters.forward.chip', // the same chip on the forward chapter
  'landing.faq.free.aPrices', // plans: "paid monthly or yearly"
  'landing.faq.bills.a', // supplier bills: money out, "you record each payment"
  'landing.chapters.cheques.body', // cheques you "pay with": money out
  'landing.chapters.invoices.body', // "payment requests" is a document name
  'landing.faq.invoices.a', // "payment requests" is a document name
  // Still says what a client "paid": its Review Desk wording is not decided yet (MUT-1204 follow-up).
  'landing.phone.body',
]);

const RETIRED: Record<'en' | 'ar', RegExp> = {
  en: /\bpaid\b|\bpay(?:s|ments?)?\b|onversion/i,
  ar: /دُفع|دفع|دفعة|دفعات|ودفعاتهم|مدفوع|تحويل/,
};

describe('landing vocabulary (ADR-426)', () => {
  for (const [language, tree] of [['en', en], ['ar', ar]] as const) {
    it(`${language}: no retired money-arriving word outside the allow-list`, () => {
      const offenders = leaves(tree as unknown as Tree, '').filter(
        ([key, text]) =>
          !ALLOWED_KEYS.has(key) && !ALLOWED_PREFIXES.some((prefix) => key.startsWith(prefix)) && RETIRED[language].test(text)
      );
      expect(offenders.map(([key]) => key)).toEqual([]);
    });
  }

  it('the allow-list names only keys that exist', () => {
    const keys = new Set(leaves(en as unknown as Tree, '').map(([key]) => key));
    for (const key of ALLOWED_KEYS) expect(keys.has(key), key).toBe(true);
  });

  it.each([
    ['landing.chapters.payment.title', 'Received? Two taps.', 'استلمت؟ نقرتان.'],
    ['landing.sample.work2', 'Final milestone', 'المرحلة الأخيرة'],
  ])('%s', (key, english, arabic) => {
    const flat = (tree: unknown) => new Map(leaves(tree as Tree, ''));
    expect(flat(en).get(key)).toBe(english);
    expect(flat(ar).get(key)).toBe(arabic);
  });
});
