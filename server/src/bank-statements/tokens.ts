import { MORE_CURRENCIES_ON, currencyExponent, MAX_AMOUNT_MINOR, type Currency } from '../money.js';

/**
 * MUT-791: the dates and the money a statement line prints. Pure.
 *
 * Dates are day first unless the statement itself shows otherwise (a first part over 12 never is a month). A date with
 * dots needs its year (`10.05` is an amount far more often than a day). Money is printed with decimals on every
 * statement, so a bare integer (a limit, a count, an instalment number) is never an amount.
 */

export interface DateToken {
  /** Where the date starts in the line's text. */
  index: number;
  length: number;
  a: number;
  b: number;
  /** Four digits, or null when the line printed none. */
  year: number | null;
  /** True when printed as yyyy-mm-dd: no day/month question. */
  iso: boolean;
}

const SLASH_DATE = /(?<![\d/.])(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?(?![\d/])/g;
const DOT_DATE = /(?<![\d/.])(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?![\d.])/g;
const ISO_DATE = /(?<![\d/.-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g;

function fullYear(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return raw.length === 2 ? 2000 + n : n;
}

/** Every date-shaped run on the line, left to right in the line's text. Plausibility is decided by `resolveDate`. */
export function datesIn(text: string): DateToken[] {
  const out: DateToken[] = [];
  for (const m of text.matchAll(ISO_DATE)) out.push({ index: m.index, length: m[0].length, a: Number(m[3]), b: Number(m[2]), year: Number(m[1]), iso: true });
  for (const pattern of [SLASH_DATE, DOT_DATE]) {
    for (const m of text.matchAll(pattern)) {
      if (out.some((d) => m.index < d.index + d.length && d.index < m.index + m[0].length)) continue;
      out.push({ index: m.index, length: m[0].length, a: Number(m[1]), b: Number(m[2]), year: fullYear(m[3]), iso: false });
    }
  }
  return out.sort((x, y) => x.index - y.index);
}

export type DateOrder = 'day-first' | 'month-first';

/** The statement's date order: month first only when some date can't be day first and none can't be month first. */
export function dateOrderOf(tokens: readonly DateToken[]): DateOrder {
  const plain = tokens.filter((t) => !t.iso);
  const dayFirstImpossible = plain.some((t) => t.b > 12 && t.a <= 12);
  const monthFirstImpossible = plain.some((t) => t.a > 12 && t.b <= 12);
  return dayFirstImpossible && !monthFirstImpossible ? 'month-first' : 'day-first';
}

function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || year < 1990 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The token as YYYY-MM-DD, or null when it is no real date. A date printed without its year takes the statement's
 * year, or the year before when that would put it after the statement's own date.
 */
export function resolveDate(token: DateToken, order: DateOrder, statementDate: string | null): string | null {
  const [day, month] = token.iso || order === 'day-first' ? [token.a, token.b] : [token.b, token.a];
  if (token.year !== null) return iso(token.year, month, day);
  if (!statementDate) return null;
  const year = Number(statementDate.slice(0, 4));
  const same = iso(year, month, day);
  if (same && same <= statementDate) return same;
  return iso(year - 1, month, day);
}

export interface MoneyToken {
  index: number;
  length: number;
  /** As printed, digits only (`1,234.50` → `1234.50`). */
  raw: string;
  /** The sign printed with it: a minus before or after, or parentheses. */
  negative: boolean;
  /** The mark printed beside it, or 'other' for a currency the API doesn't take. */
  currency: Currency | 'other' | null;
}

// `¤` stands in for `E£` (the Egyptian pound), so its `£` is not read as sterling (MUT-2421).
const SYMBOL = MORE_CURRENCIES_ON ? '₪$€£¤' : '₪$€£';
const MONEY = new RegExp(
  String.raw`(\()?([-−])?\s?([${SYMBOL}])?\s?([-−])?(\d{1,3}(?:,\d{3})+(?:\.\d{1,3})?|\d+\.\d{1,3})(?![\d.,]\d)\s?([${SYMBOL}])?([-−])?(\))?`,
  'gu',
);
const SYMBOLS: Record<string, Currency | 'other'> = { '₪': 'ILS', $: 'USD', '€': 'EUR', ...(MORE_CURRENCIES_ON ? { '£': 'GBP', '¤': 'EGP' } : { '£': 'other' }) };

/** What isn't money even with decimals: a percentage and an exchange rate's four decimals (`3.1100`). */
const NOT_MONEY = [/(?<![\d.])\d{1,3}(?:\.\d+)?\s*%|%\s*\d{1,3}(?:\.\d+)?(?![\d.])/g, /(?<![\d.,])\d+\.\d{4,}(?![\d])/g];

/** Every amount printed with decimals on the text, left to right, with its sign and mark. Dates are blanked first. */
export function moneyIn(text: string): MoneyToken[] {
  let cleaned = MORE_CURRENCIES_ON ? text.replace(/[Ee]£/g, ' ¤') : text;
  for (const d of datesIn(text)) cleaned = cleaned.slice(0, d.index) + ' '.repeat(d.length) + cleaned.slice(d.index + d.length);
  for (const pattern of NOT_MONEY) cleaned = cleaned.replace(pattern, (m) => ' '.repeat(m.length));
  const out: MoneyToken[] = [];
  for (const m of cleaned.matchAll(MONEY)) {
    const [, open, minusBefore, before, minusAfterSymbol, raw = '', after, minusAfter, close] = m;
    const mark = before ?? after;
    out.push({
      index: m.index,
      length: m[0].length,
      raw: raw.replace(/,/g, ''),
      negative: Boolean(minusBefore || minusAfterSymbol || minusAfter || (open && close)),
      currency: mark ? (SYMBOLS[mark] ?? null) : null,
    });
  }
  return out;
}

/** The amount in minor units of `currency`, or null for too many decimals, zero, or past the API's bound. */
export function toMinor(raw: string, currency: Currency): bigint | null {
  const digits = currencyExponent(currency);
  const [whole = '', frac = ''] = raw.split('.');
  if (frac.length > digits) return null;
  const minor = BigInt(whole || '0') * 10n ** BigInt(digits) + BigInt(frac.padEnd(digits, '0') || '0');
  return minor > 0n && minor <= MAX_AMOUNT_MINOR ? minor : null;
}

/**
 * Currency words a statement prints beside its amounts or in its header (folded text). The specific name comes before
 * the generic one it contains (دينار كويتي before دينار, e£ before £): each match is taken out before the next.
 */
const CURRENCY_WORDS: ReadonlyArray<[Currency | 'other', RegExp]> = [
  // MUT-2421: the four, only while MORE_CURRENCIES is on.
  ...(MORE_CURRENCIES_ON
    ? ([
      ['KWD', /(?<![\p{L}])(?:kwd|kd|دينار كويتي)(?![\p{L}])|د\.ك/u],
      ['EGP', /(?<![\p{L}])(?:egp|جنيه مصري)(?![\p{L}])|e£|ج\.م/u],
      ['LBP', /(?<![\p{L}])(?:lbp|ليرة لبنانية|ليره لبنانيه)(?![\p{L}])|ل\.ل/u],
      ['GBP', /(?<![\p{L}])(?:gbp|جنيه استرليني|לירה שטרלינג)(?![\p{L}])|£/u],
      ] satisfies Array<[Currency, RegExp]>)
    : []),
  ['ILS', /(?<![\p{L}])(?:ש"ח|שח|שקל|שקלים|ils|nis|شيكل|شيقل)(?![\p{L}])/u],
  ['USD', /(?<![\p{L}])(?:usd|דולר|دولار)(?![\p{L}])/u],
  ['EUR', /(?<![\p{L}])(?:eur|euro|יורו|يورو)(?![\p{L}])/u],
  ['JOD', /(?<![\p{L}])(?:jod|jd|دينار)(?![\p{L}])|د\.ا/u],
  ['other', MORE_CURRENCIES_ON ? /(?<![\p{L}])(?:sar|aed|ريال|درهم|جنيه)(?![\p{L}])/u : /(?<![\p{L}])(?:gbp|sar|aed|egp|ريال|درهم|جنيه)(?![\p{L}])/u],
];

/** The currencies a cell or line names in words or symbols (folded text). */
export function currenciesNamed(folded: string): Array<Currency | 'other'> {
  const named = new Set<Currency | 'other'>();
  let rest = folded;
  for (const [currency, pattern] of CURRENCY_WORDS) {
    if (!pattern.test(rest)) continue;
    named.add(currency);
    rest = rest.replace(new RegExp(pattern.source, 'gu'), ' ');
  }
  for (const [symbol, currency] of Object.entries(SYMBOLS)) if (rest.includes(symbol)) named.add(currency);
  return [...named];
}
