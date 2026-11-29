import { currencyExponent, type Currency } from '../../money.js';
import { decimalPlacesIn } from './amounts.js';
import { keywords as wordSet, hasKeyword, type KeywordSet } from './keywords.js';
import type { Row } from './types.js';

/** MUT-441: the currency a receipt names, by symbol, code or word. Only the API's currencies are ever suggested. */

const SUPPORTED: ReadonlyArray<[Currency, readonly string[], KeywordSet]> = [
  ['ILS', ['₪'], wordSet('ils', 'nis', 'ש"ח', 'שח', /* MUT-632: "in shekels", with or without its quotes */ 'בש"ח', 'בשח', 'שקל', 'שקלים', 'شيكل', 'شيقل', 'ش.ج')],
  ['USD', ['$'], wordSet('usd', 'dollar', 'دولار', 'דולר')],
  ['EUR', ['€'], wordSet('eur', 'euro', 'יורו', 'يورو')],
  // The dinar and dirham abbreviations differ only in their alef (د.أ, د.إ), which folding merges: matched unfolded.
  ['JOD', ['د.أ', 'د.ا'], wordSet('jod', 'jd', 'دينار')],
];

/** Currencies the API doesn't take: named on a receipt, they make the currency unknown rather than a wrong one. */
const UNSUPPORTED: KeywordSet = wordSet('sar', 'aed', 'qar', 'bhd', 'omr', 'kwd', 'gbp', 'egp', 'ر.س', 'ريال', 'درهم', 'جنيه');
const UNSUPPORTED_SYMBOLS = ['£', 'د.إ'];

/** MUT-540 (E3): every currency mark above, symbol or word, as one pattern over folded text. */
const MARKS = new RegExp(
  SUPPORTED.flatMap(([, symbols, words]) => [...symbols.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), ...words.map((w) => w.source)]).join('|'),
  'gu',
);

/** MUT-540 (E3): a row's folded text with the currency marks it names taken out (₪, ש"ח, NIS…). */
export function withoutCurrencyMarks(folded: string): string {
  return folded.replace(MARKS, ' ');
}

export function currenciesOn(row: Row): { supported: Currency[]; unsupported: boolean } {
  const supported = SUPPORTED.filter(([, symbols, words]) => symbols.some((s) => row.text.includes(s)) || hasKeyword(row.folded, words)).map(([code]) => code);
  // `$` inside "US$" or a dollar sign next to a dinar marker still counts once each; a row naming two is ambiguous.
  return { supported, unsupported: hasKeyword(row.folded, UNSUPPORTED) || UNSUPPORTED_SYMBOLS.some((s) => row.text.includes(s)) };
}

/**
 * MUT-633: the codes of unsupported currencies a receipt can name without doubt: an ISO code, or a symbol only one
 * currency uses. A word that fits several (`ريال` is a riyal of Saudi Arabia, Qatar or Oman) names none.
 */
const UNSUPPORTED_CODES: ReadonlyArray<[string, KeywordSet, readonly string[]]> = [
  ['SAR', wordSet('sar'), ['ر.س']],
  ['AED', wordSet('aed'), ['د.إ']],
  ['QAR', wordSet('qar'), []],
  ['BHD', wordSet('bhd'), []],
  ['OMR', wordSet('omr'), []],
  ['KWD', wordSet('kwd'), []],
  ['GBP', wordSet('gbp'), ['£']],
  ['EGP', wordSet('egp'), []],
];

export interface UnsupportedCurrencyReading {
  code: string;
  rule: number;
  conf: number;
}

const RULE_UNSUPPORTED_NAMED = 0.88;

/**
 * MUT-633: the ISO code of an unsupported currency the receipt names, when `readCurrency` found none to suggest: the
 * clearest row naming one speaks for it (as in `readCurrency`). Two different ones, or one named only by a word that
 * fits several, name nothing.
 */
export function readUnsupportedCurrency(rows: readonly Row[]): UnsupportedCurrencyReading | null {
  const found = new Map<string, Row>();
  for (const row of rows) {
    for (const [code, words, symbols] of UNSUPPORTED_CODES) {
      if (!hasKeyword(row.folded, words) && !symbols.some((s) => row.text.includes(s))) continue;
      if (row.conf > (found.get(code)?.conf ?? -1)) found.set(code, row);
    }
  }
  if (found.size !== 1) return null;
  const [[code, row]] = [...found] as [[string, Row]];
  return { code, rule: RULE_UNSUPPORTED_NAMED, conf: row.conf };
}

export interface CurrencyReading {
  code: Currency;
  rule: number;
  conf: number;
}

const ON_TOTAL_ROW = 0.92;
const ONLY_ONE_NAMED = 0.88;

/**
 * The receipt's currency: the one its total row names; else the only one any row names. Two different ones with
 * none on the total row, or any currency the API doesn't take, is no answer.
 */
export function readCurrency(rows: readonly Row[], totalRow: Row | null): CurrencyReading | null {
  if (totalRow) {
    const onTotal = currenciesOn(totalRow);
    if (onTotal.supported.length === 1 && !onTotal.unsupported) return { code: onTotal.supported[0]!, rule: ON_TOTAL_ROW, conf: totalRow.conf };
  }
  // MUT-586: the clearest row naming a currency speaks for it, not the first: a header line read poorly would
  // otherwise sink a ₪ printed clearly further down.
  const found = new Map<Currency, Row>();
  for (const row of rows) {
    const named = currenciesOn(row);
    if (named.unsupported) return null;
    for (const code of named.supported) if (row.conf > (found.get(code)?.conf ?? -1)) found.set(code, row);
  }
  if (found.size !== 1) return null;
  const [[code, row]] = [...found] as [[Currency, Row]];
  return { code, rule: ONLY_ONE_NAMED, conf: row.conf };
}

/** A receipt naming no currency, whose money is all printed with three decimals, is in dinars (see inferFromDecimals). */
const RULE_THREE_DECIMALS = 0.8;
/** At least this many three-decimal amounts, and none with one or two decimals. */
const MIN_THREE_DECIMAL_AMOUNTS = 3;

/**
 * MUT-441 benchmark: OCR often mangles the dinar's word or sign ("دينان", "(د.)"), and then nothing names the
 * currency. JOD is the only currency the API takes that prints three decimals, so a receipt naming none (not even one
 * the API doesn't take), with at least MIN_THREE_DECIMAL_AMOUNTS amounts all printed with three decimals, is read as
 * JOD; its confidence is the rule times the mean confidence of those rows.
 */
export function inferFromDecimals(rows: readonly Row[]): CurrencyReading | null {
  const confs: number[] = [];
  for (const row of rows) {
    const named = currenciesOn(row);
    if (named.unsupported || named.supported.length > 0) return null;
    for (const places of decimalPlacesIn(row.text)) {
      if (places === 1 || places === 2) return null;
      if (places === 3) confs.push(row.conf);
    }
  }
  if (confs.length < MIN_THREE_DECIMAL_AMOUNTS) return null;
  return { code: 'JOD', rule: RULE_THREE_DECIMALS, conf: confs.reduce((a, b) => a + b, 0) / confs.length };
}

export function exponentOf(reading: CurrencyReading | null): number | null {
  return reading ? currencyExponent(reading.code) : null;
}
