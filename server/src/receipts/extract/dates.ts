import { isConfident } from './confidence.js';
import { DATE_LABEL, DUE, hasKeyword, ISSUE_DATE, OTHER_DATE, PRINT_STAMP, VALIDITY } from './keywords.js';
import { foldForMatch } from './normalize.js';
import { otherInvoiceRows } from './other-invoice.js';
import { withoutReference } from './referenced-number.js';
import { confOf } from './rows.js';
import type { Row } from './types.js';

/** MUT-441: the receipt's date, as YYYY-MM-DD. Day first, as IL, PS and JO receipts print it. Pure. */

const MONTH_NAMES: ReadonlyArray<[string, number]> = ([
  ...['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].flatMap((m, i): Array<[string, number]> => [
    [m, i + 1],
    [m.slice(0, 3), i + 1],
  ]),
  ['sept', 9] as [string, number],
  ...['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'].map((m, i): [string, number] => [m, i + 1]),
  ['מרס', 3] as [string, number],
  // MUT-504: the abbreviations Israeli invoices print ("17-פבר-26"); מרץ and מאי are already whole.
  ...['ינו', 'פבר', '', 'אפר', '', 'יונ', 'יול', 'אוג', 'ספט', 'אוק', 'נוב', 'דצמ'].flatMap((m, i): Array<[string, number]> => (m ? [[m, i + 1]] : [])),
  ...['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'].map((m, i): [string, number] => [m, i + 1]),
  ['يونيه', 6] as [string, number],
  ['يوليه', 7] as [string, number],
  // Levantine names, as Palestinian and Jordanian receipts print them.
  ...['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'].map((m, i): [string, number] => [m, i + 1]),
] as Array<[string, number]>).map(([name, month]): [string, number] => [foldForMatch(name), month]);

const MONTH_BY_NAME = new Map(MONTH_NAMES);
/** Longest first, so "تشرين الاول" wins over a shorter name inside it. */
const MONTH_ALTERNATION = [...MONTH_BY_NAME.keys()].sort((a, b) => b.length - a.length).join('|');

const YMD = /(?<!\d)(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/;
const DMY = /(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/;
/**
 * `28 October 2026`, `6th May 2026` (MUT-590), `5 בנובמבר 2026` (Hebrew's ב "in"), `3 تشرين الأول 2026`, and with an abbreviated month and a
 * two-digit year, `17-פבר-26`, `5 נוב' 2026`, `17-Feb-26` (MUT-504). A two-digit year is never the start of a time or
 * of a price (`2 may 12.50`).
 */
const DAY_NAME_YEAR = new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:ב|-)?\\s*(${MONTH_ALTERNATION})(?![\\p{L}])[.']?[\\s,-]*(\\d{4}|\\d{2})(?![\\d:]|[.,]\\d)`, 'u');
/** `Oct 28, 2026`. */
const NAME_DAY_YEAR = new RegExp(`(?<![\\p{L}])(${MONTH_ALTERNATION})\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})(?!\\d)`, 'u');

const RULE_FULL = 0.85;
const RULE_TWO_DIGIT_YEAR = 0.75;
/** Day and month read the other way round (a middle number past 12): a US-style date. */
const SWAPPED_PENALTY = 0.1;
const LABELLED_BONUS = 0.1;
const RULE_CAP = 0.95;
/**
 * MUT-514 (D1): a receipt is uploaded at most this long after its date, and never before it (a day's slack for time
 * zones). A date outside that window is an OCR misread of the year (2026 read as 2020).
 */
const MAX_RECEIPT_AGE_DAYS = 730;
const FUTURE_SLACK_DAYS = 1;
const DAY_MS = 86_400_000;
/** MUT-514 (D2): glyphs OCR prints for a 1. One touching a date's first digit means that digit lost a 1 before it. */
const ONE_GLYPH = /[!lI]$/;

export interface DateReading {
  iso: string;
  rule: number;
  conf: number;
}

function iso(year: number, month: number, day: number): string | null {
  const y = year < 100 ? 2000 + year : year;
  if (y < 2000 || y > 2099 || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(y, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return date.toISOString().slice(0, 10);
}

/** A range of two dates (`20/07/26-19/08/26`, `2026-09-01 – 2026-09-30`): a billing period, never the receipt's date. */
const DATE_RANGE = /(?<!\d)(?:\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4})\s*[-–—]\s*(?:\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4})(?!\d)/g;
const HAS_DATE_RANGE = new RegExp(DATE_RANGE.source);

interface Found {
  iso: string;
  rule: number;
  /** What was printed, to find the box it was read from. */
  printed: string;
  /** What `text` has before a numeric date (for the glyph guard); null for a date with a month name. */
  before: string | null;
}

function dateIn(text: string, folded: string): Found | null {
  const ymd = YMD.exec(text);
  if (ymd) {
    const found = iso(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
    if (found) return { iso: found, rule: RULE_FULL, printed: ymd[0], before: text.slice(0, ymd.index) };
  }
  const dmy = DMY.exec(text);
  if (dmy) {
    const [day, month, year] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
    const rule = dmy[3]!.length === 4 ? RULE_FULL : RULE_TWO_DIGIT_YEAR;
    const found = iso(year, month, day);
    if (found) return { iso: found, rule, printed: dmy[0], before: text.slice(0, dmy.index) };
    const swapped = month > 12 ? iso(year, day, month) : null;
    if (swapped) return { iso: swapped, rule: rule - SWAPPED_PENALTY, printed: dmy[0], before: text.slice(0, dmy.index) };
  }
  const named = DAY_NAME_YEAR.exec(folded);
  if (named) {
    const found = iso(Number(named[3]), MONTH_BY_NAME.get(named[2]!) ?? 0, Number(named[1]));
    if (found) return { iso: found, rule: named[3]!.length === 4 ? RULE_FULL : RULE_TWO_DIGIT_YEAR, printed: named[0], before: null };
  }
  const english = NAME_DAY_YEAR.exec(folded);
  if (english) {
    const found = iso(Number(english[3]), MONTH_BY_NAME.get(english[1]!) ?? 0, Number(english[2]));
    if (found) return { iso: found, rule: RULE_FULL, printed: english[0], before: null };
  }
  return null;
}

/** MUT-591: how telling a row's date label is: the issue date's own, a plain one, or another date's. */
const RANK_ISSUE = 2;
const RANK_PLAIN = 1;
const RANK_OTHER = 0;

interface Candidate extends DateReading {
  labelled: boolean;
  rank: number;
  /**
   * MUT-514 (D1, D2): outside the upload window, or its first digit damaged. Never the answer, but it still counts
   * when the dates disagree (OV-2): a bill that lists an older date is still a bill.
   */
  excluded: boolean;
}

/** The days a receipt uploaded on `receivedOn` can be dated: [receivedOn − MAX_RECEIPT_AGE_DAYS, receivedOn + 1]. */
export interface DateWindow {
  from: string;
  to: string;
}

export function dateWindow(receivedOn: string | undefined): DateWindow | null {
  const at = receivedOn ? Date.parse(`${receivedOn}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(at)) return null;
  const day = (offset: number) => new Date(at + offset * DAY_MS).toISOString().slice(0, 10);
  return { from: day(-MAX_RECEIPT_AGE_DAYS), to: day(FUTURE_SLACK_DAYS) };
}

function candidateOn(row: Row, window: DateWindow | null): Candidate | null {
  // MUT-504: a card's or a contract's validity date, and an invoice's due date, are never the receipt's.
  if (hasKeyword(row.folded, VALIDITY) || hasKeyword(row.folded, DUE)) return null;
  // MUT-2797: a date printed after «about invoice …» is that invoice's.
  const own = withoutReference(row.folded);
  const found = dateIn((own === row.folded ? row.text : own).replace(DATE_RANGE, ' '), own.replace(DATE_RANGE, ' '));
  if (!found) return null;
  const labelled = hasKeyword(row.folded, DATE_LABEL);
  const rule = Math.min(RULE_CAP, found.rule + (labelled ? LABELLED_BONUS : 0));
  const printed = foldForMatch(found.printed);
  const outside = window !== null && (found.iso < window.from || found.iso > window.to);
  const damaged = found.before !== null && ONE_GLYPH.test(found.before);
  const rank = hasKeyword(row.folded, ISSUE_DATE) ? RANK_ISSUE : hasKeyword(row.folded, OTHER_DATE) ? RANK_OTHER : RANK_PLAIN;
  return { iso: found.iso, rule, conf: confOf(row, (part) => part.folded.includes(printed)), labelled, rank, excluded: outside || damaged };
}

/**
 * MUT-1792: rows whose dates are never the document's own. A billing period (`לתקופה מ: 25/12/25 עד: 24/01/26`, or two
 * dates joined by עד / to) and a payments table row (`27/01/2026 ********4132 כרטיס אשראי`: the charge date, a card tail).
 * Israeli tax invoices (Cellopark) print the document date bare in the header, with no label, above both.
 */
const PERIOD_ROW = /(?<![\p{L}])(?:לתקופה|תקופת|תקופה|billing period)(?![\p{L}])|\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}\D{0,6}(?<![\p{L}])(?:עד|to|until)(?![\p{L}])\D{0,6}\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}/u;
const PAYMENT_ROW = /(?<![\p{L}])(?:אשראי|ויזה|ישראכרט|מאסטרקארד|דיינרס|העברה בנקאית|המחאה|שיק|מזומן|visa|mastercard|isracard|amex|diners)(?![\p{L}])|[*xX•]{3,}\s*\d{3,4}(?!\d)/u;

/** MUT-591: a browser's page header (`11/03/2026, 10:30`), on a print that carries its address. */
const BROWSER_STAMP = /\d{1,2}:\d{2}\s+\d{1,2}\/\d{1,2}\/\d{2,4},|\d{1,2}\/\d{1,2}\/\d{2,4},\s*\d{1,2}:\d{2}/;
const isBrowserHeader = (rows: readonly Row[], index: number): boolean => index === 0 && BROWSER_STAMP.test(rows[0]!.text) && rows.some((row) => /https?:\/\//.test(row.folded));

/**
 * A period row always sits out; a payment row or a print stamp only when it is unlabelled (`תאריך תשלום 12/05/2026`
 * stays a date).
 */
const ancillary = (row: Row, c: Candidate): boolean => PERIOD_ROW.test(row.folded) || (!c.labelled && (PAYMENT_ROW.test(row.folded) || hasKeyword(row.folded, PRINT_STAMP)));

const score = (c: DateReading) => c.rule * c.conf;
const surest = (candidates: readonly Candidate[]) => candidates.reduce<Candidate | null>((best, c) => (!best || score(c) > score(best) ? c : best), null);

/**
 * The receipt's date. A sure date after a date label wins (an invoice's issue date over the dates it lists), unless
 * two sure dates of the same label rank differ (MUT-591: the issue date's label, then a plain one, then others). With none, the surest date, but only when every date on the receipt is the same day
 * and the receipt prints no billing period: a bill or a statement lists many dates (trips, earlier payments), and
 * picking one would suggest a wrong date (MUT-504). The first wins a tie. MUT-514: an excluded date (outside the upload
 * window, or glyph-damaged) is never the answer, but it still counts as one of the dates that must agree.
 */
export function readDate(rows: readonly Row[], window: DateWindow | null = null): DateReading | null {
  // MUT-2797: a sentence about another invoice holds none of this one's dates, not even one to disagree with.
  const elsewhere = otherInvoiceRows(rows);
  const entries = rows.flatMap((row, index) => {
    const c = elsewhere.has(index) ? null : candidateOn(row, window);
    return c ? [{ c, other: ancillary(row, c) || isBrowserHeader(rows, index) }] : [];
  });
  // MUT-1792: the header's own dates decide; a period's or a payment's date only counts when the header prints none.
  const header = entries.filter((e) => !e.other);
  const candidates = (header.length ? header : entries).map((e) => e.c);
  const sure = candidates.filter((c) => c.labelled && isConfident(score(c)));
  // MUT-591: only the best-ranked labels present speak.
  const best = Math.max(...sure.map((c) => c.rank));
  const sureLabelled = sure.filter((c) => c.rank === best);
  if (sureLabelled.length) return new Set(sureLabelled.map((c) => c.iso)).size > 1 ? null : strip(surest(sureLabelled.filter((c) => !c.excluded)));
  const bill = rows.some((row) => HAS_DATE_RANGE.test(row.text));
  if (bill || new Set(candidates.map((c) => c.iso)).size > 1) return null;
  return strip(surest(candidates.filter((c) => !c.excluded)));
}

const strip = (c: Candidate | null): DateReading | null => (c ? { iso: c.iso, rule: c.rule, conf: c.conf } : null);

/** MUT-1792: the date one row prints (a payments table's charge date), never an excluded one; null when it prints none or two. */
export function readRowDate(row: Row, window: DateWindow | null = null): DateReading | null {
  const c = candidateOn(row, window);
  return c && !c.excluded ? strip(c) : null;
}

/** MUT-1059: the rows that print `iso` as a date (a validity, due date or billing period never counts), for the time read beside it. */
export function dateRowIndexes(rows: readonly Row[], iso: string): number[] {
  return rows.flatMap((row, index) => (candidateOn(row, null)?.iso === iso ? [index] : []));
}
