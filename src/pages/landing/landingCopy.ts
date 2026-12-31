import type { Currency } from '../../lib/utils';

/**
 * The name of every currency the app supports, for the landing page's
 * currency answer. A `Record<Currency, …>` so adding a currency to the type
 * without naming it here fails to compile — the page can't under-claim or
 * over-claim what the app supports.
 */
export const CURRENCY_NAME_KEYS: Record<Currency, string> = {
  USD: 'landing.currency.USD',
  ILS: 'landing.currency.ILS',
  EUR: 'landing.currency.EUR',
  JOD: 'landing.currency.JOD',
  GBP: 'landing.currency.GBP',
  EGP: 'landing.currency.EGP',
  LBP: 'landing.currency.LBP',
  KWD: 'landing.currency.KWD',
};

/** MUT-2421: named by the currency answer only while the server takes them (`newCurrencies` on GET /v1/self-service). */
const NEW_CURRENCIES: readonly Currency[] = ['GBP', 'EGP', 'LBP', 'KWD'];

export const faqCurrencyKeys = (newCurrencies: boolean): string[] =>
  (Object.keys(CURRENCY_NAME_KEYS) as Currency[]).filter((code) => newCurrencies || !NEW_CURRENCIES.includes(code)).map((code) => CURRENCY_NAME_KEYS[code]);

/**
 * One FAQ question: `landing.faq.<id>.q` and its answer `.a`. An entry with `open` answers `.aOpen` while signup is
 * open (MUT-369); one with `starter` answers `.aStarter` while the free Starter plan is on (MUT-731), which wins;
 * one with `prices` answers `.aPrices` while the page shows the plans' prices (MUT-365), which wins over both.
 */
export interface FaqEntry {
  id: string;
  open?: true;
  starter?: true;
  prices?: true;
  /** Asked only while the free Starter plan is on: invoicing for everyone ships with it (MUT-736). */
  starterOnly?: true;
}

/**
 * The questions, in page order (2026-11 refresh). `faq.try` and `faq.backup` stay in `landing.json` but are no longer
 * asked: the page is for people with an account, and the answers lived in the portal.
 */
export const FAQ_ENTRIES: readonly FaqEntry[] = [
  { id: 'free', open: true, starter: true, prices: true },
  { id: 'invoices', starterOnly: true },
  { id: 'receipts' },
  { id: 'bills' },
  { id: 'accountant' },
  { id: 'businesses', starter: true },
  { id: 'currencies' },
  { id: 'signin' },
  { id: 'data' },
  { id: 'phone' },
];

/** The FAQ entry whose answer lists the supported currencies. */
export const FAQ_CURRENCY_ID = 'currencies';

export interface LandingState {
  signupOpen: boolean;
  starter: boolean;
  /** MUT-365: the pricing section is showing. */
  prices?: boolean;
}

/** The questions this page asks, each with the key of the answer it gives. */
export function faqFor({ signupOpen, starter, prices = false }: LandingState): { id: string; questionKey: string; answerKey: string }[] {
  return FAQ_ENTRIES.filter((entry) => starter || !entry.starterOnly).map((entry) => {
    const variant = prices && entry.prices ? 'aPrices' : starter && entry.starter ? 'aStarter' : signupOpen && entry.open ? 'aOpen' : 'a';
    return { id: entry.id, questionKey: `landing.faq.${entry.id}.q`, answerKey: `landing.faq.${entry.id}.${variant}` };
  });
}

/** Joins the localized currency names as a natural-language list. */
export function formatCurrencyList(names: string[], locale: string): string {
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names);
}
