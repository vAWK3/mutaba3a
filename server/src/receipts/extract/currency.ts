import { currencyExponent, MORE_CURRENCIES_ON, type Currency } from '../../money.js';
import { decimalPlacesIn } from './amounts.js';
import { keywords as wordSet, hasKeyword, type KeywordSet } from './keywords.js';
import type { Row } from './types.js';

/** MUT-441: the currency a receipt names, by symbol, code or word. Only the API's currencies are ever suggested. */

/**
 * The specific mark comes before the generic one it contains (دينار كويتي before دينار, E£ before £): each entry's marks
 * are taken out of the row before the next is looked for.
 */
type Marks = [Currency, readonly string[], KeywordSet];
/** MUT-2421: read only while MORE_CURRENCIES is on. */
const MORE: ReadonlyArray<Marks> = [
  ['KWD', ['د.ك'], wordSet('kwd', 'kd', 'دينار كويتي', 'דינר כוויתי')],
  ['EGP', ['E£', 'e£', 'ج.م'], wordSet('egp', 'جنيه مصري', 'לירה מצרית')],
  ['LBP', ['ل.ل'], wordSet('lbp', 'ليرة لبنانية', 'ليره لبنانيه', 'לירה לבנונית')],
  ['GBP', ['£'], wordSet('gbp', 'جنيه استرليني', 'جنيه إسترليني', 'לירה שטרלינג')],
];
const SUPPORTED: ReadonlyArray<Marks> = [
  ...(MORE_CURRENCIES_ON ? MORE : []),
  ['ILS', ['₪'], wordSet('ils', 'nis', 'ש"ח', 'שח', /* MUT-632: "in shekels", with or without its quotes */ 'בש"ח', 'בשח', /* MUT-591: ש"ח as some PDF layers print it, backwards */ 'ח"ש', 'שקל', 'שקלים', 'شيكل', 'شيقل', 'ش.ج')],
  ['USD', ['$'], wordSet('usd', 'dollar', 'دولار', 'דולר')],
  ['EUR', ['€'], wordSet('eur', 'euro', 'יורו', 'يورو')],
  // The dinar and dirham abbreviations differ only in their alef (د.أ, د.إ), which folding merges: matched unfolded.
  ['JOD', ['د.أ', 'د.ا'], wordSet('jod', 'jd', 'دينار')],
];

/** Currencies the API doesn't take: named on a receipt, they make the currency unknown rather than a wrong one. */
// Bare `جنيه` is several countries' pound, so it stays unknown either way (MUT-2421).
const UNSUPPORTED: KeywordSet = wordSet('sar', 'aed', 'qar', 'bhd', 'omr', ...(MORE_CURRENCIES_ON ? [] : ['kwd', 'gbp', 'egp']), 'ر.س', 'ريال', 'درهم', 'جنيه');
const UNSUPPORTED_SYMBOLS = MORE_CURRENCIES_ON ? ['د.إ'] : ['£', 'د.إ'];

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** MUT-540 (E3): every currency mark above, symbol or word, as one pattern over folded text. */
const MARKS = new RegExp(SUPPORTED.flatMap(([, symbols, words]) => [...symbols.map(escaped), ...words.map((w) => w.source)]).join('|'), 'gu');

/** MUT-540 (E3): a row's folded text with the currency marks it names taken out (₪, ש"ח, NIS…). */
export function withoutCurrencyMarks(folded: string): string {
  return folded.replace(MARKS, ' ');
}

export function currenciesOn(row: Row): { supported: Currency[]; unsupported: boolean } {
  let { text, folded } = row;
  const supported: Currency[] = [];
  // `$` inside "US$" or a dollar sign next to a dinar marker still counts once each; a row naming two is ambiguous.
  for (const [code, symbols, words] of SUPPORTED) {
    if (!symbols.some((s) => text.includes(s)) && !hasKeyword(folded, words)) continue;
    supported.push(code);
    for (const s of symbols) text = text.split(s).join(' ');
    for (const w of words) folded = folded.replace(new RegExp(w.source, 'gu'), ' ');
  }
  return { supported, unsupported: hasKeyword(folded, UNSUPPORTED) || UNSUPPORTED_SYMBOLS.some((s) => text.includes(s)) };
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
  ...(MORE_CURRENCIES_ON ? [] : ([['KWD', wordSet('kwd'), []], ['GBP', wordSet('gbp'), ['£']], ['EGP', wordSet('egp'), []]] satisfies Array<[string, KeywordSet, readonly string[]]>)),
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
 * currency. KWD prints three decimals too (MUT-2421), but the guess stays JOD: a receipt naming none (not even one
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
