import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { MoneyParseError, isSupportedCurrency, parseMoney, type Currency } from '../money.js';

/**
 * MUT-1575 (epic MUT-989, ADR-562): reads a payslip PDF's TEXT LAYER and proposes the net pay, the month it names and
 * whether it names the employee. It runs in memory for one request: no OCR sidecar, no model, no third party, and the
 * text never leaves this module. What it returns is a number, a month and two booleans; every failure is a fixed code
 * with no cause, so no payslip text can ride an error into a log line or Sentry (ADR-396 d5). A scanned (image-only)
 * payslip has no text layer and reads as NONE: the person types the amount.
 *
 * `readPayslipLines` is pure (lines in, proposal out) so the three layouts (Arabic, Hebrew, English) are tested without
 * a PDF; `extractPdfLines` is the only part that touches pdfjs.
 */

export type PayslipReadStatus = 'READ' | 'UNSURE' | 'NONE';

export interface PayslipReading {
  status: PayslipReadStatus;
  /** Net pay in minor units of `currency`; null unless status READ. */
  netMinor: bigint | null;
  /** The month the text names as the payslip's own: 'YYYY-MM'; null when it names none or several. */
  readMonth: string | null;
  /** True: the text names the payslip's month; false: it names another one; null: no month found. */
  monthAgrees: boolean | null;
  /** True: the employee's name (first and last) or the last 4 digits of their ID are in the text; false: neither. */
  employeeAgrees: boolean;
}

export interface PayslipReadContext {
  currency: string;
  /** The month the payslip was filed for, 'YYYY-MM'. */
  month: string;
  firstName: string;
  lastName: string;
  idNumberLast4: string | null;
}

/** A text-reading failure: a code and a fixed message, never the file's text or a library message that might quote it. */
export type PayslipReadErrorCode = 'unreadable' | 'too_large' | 'timeout' | 'encrypted';

const MESSAGES: Record<PayslipReadErrorCode, string> = {
  unreadable: 'The payslip could not be read',
  too_large: 'The payslip is over the reading limits',
  timeout: 'Reading the payslip timed out',
  encrypted: 'The payslip is protected',
};

export class PayslipReadError extends Error {
  readonly code: PayslipReadErrorCode;
  constructor(code: PayslipReadErrorCode) {
    super(MESSAGES[code]);
    this.name = 'PayslipReadError';
    this.code = code;
  }
}

/** A payslip is one or two pages; three are read at most, and the whole read has this long. */
export const MAX_PAGES = 3;
export const MAX_LINES = 600;
export const READ_TIMEOUT_MS = 10_000;

// ---- the pure part ---------------------------------------------------------------------------------------------------

/** What labels the net pay in the three languages of a payslip (compared after `fold`). */
const NET_LABELS: readonly string[] = [
  'net pay',
  'net salary',
  'net to pay',
  'net wage',
  'נטו לתשלום',
  'שכר נטו',
  'נטו',
  'صافي الراتب',
  'صافي المعاش',
  'صافي الاجر',
  'صافي المستحق',
  'صافي الدفع',
];

/** A label that looks like net pay but is a different figure ("net before", "gross"): the line is skipped. */
const NOT_NET: readonly string[] = ['gross', 'ברוטו', 'اجمالي', 'إجمالي'];

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EXT_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';

/** Digits to ASCII, direction marks and tatweel gone, case and Arabic hamza forms folded, whitespace collapsed. */
export function fold(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFKC')) {
    const a = ARABIC_INDIC.indexOf(ch);
    const b = EXT_ARABIC_INDIC.indexOf(ch);
    out += a >= 0 ? String(a) : b >= 0 ? String(b) : ch;
  }
  return out
    .replace(/[‎‏‪-‮⁦-⁩ـ]/g, '')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Money-looking tokens in a folded line, as canonical decimal text ("1234.56"); thousands marks of either style handled. */
export function amountsIn(line: string): string[] {
  const out: string[] = [];
  for (const token of line.match(/\d[\d.,']*\d|\d/g) ?? []) {
    const compact = token.replace(/'/g, '');
    // The last separator is the decimal one when 1 or 2 digits follow it; every other separator is a thousands mark.
    const decimal = /[.,](\d{1,2})$/.exec(compact);
    const whole = decimal ? compact.slice(0, compact.length - decimal[0].length) : compact;
    if (!/^\d{1,3}([.,]\d{3})*$|^\d+$/.test(whole)) continue;
    const digits = whole.replace(/[.,]/g, '');
    if (digits.length > 12) continue;
    out.push(decimal ? `${digits}.${decimal[1]}` : digits);
  }
  return out;
}

const MONTHS: ReadonlyArray<readonly string[]> = [
  ['january', 'ינואר', 'كانون الثاني', 'يناير'],
  ['february', 'פברואר', 'شباط', 'فبراير'],
  ['march', 'מרץ', 'اذار', 'مارس'],
  ['april', 'אפריל', 'نيسان', 'ابريل'],
  ['may', 'מאי', 'ايار', 'مايو'],
  ['june', 'יוני', 'حزيران', 'يونيو'],
  ['july', 'יולי', 'تموز', 'يوليو'],
  ['august', 'אוגוסט', 'اب', 'اغسطس'],
  ['september', 'ספטמבר', 'ايلول', 'سبتمبر'],
  ['october', 'אוקטובר', 'تشرين الاول', 'اكتوبر'],
  ['november', 'נובמבר', 'تشرين الثاني', 'نوفمبر'],
  ['december', 'דצמבר', 'كانون الاول', 'ديسمبر'],
];

/** The months a folded text names: 'MM/YYYY', 'MM-YYYY', 'YYYY-MM', and a month's name with its year. */
export function monthsIn(folded: string): Set<string> {
  const found = new Set<string>();
  const add = (year: number, month: number) => {
    if (year >= 2000 && year <= 2099 && month >= 1 && month <= 12) found.add(`${year}-${String(month).padStart(2, '0')}`);
  };
  for (const m of folded.matchAll(/(?<!\d)(\d{1,2})\s*[./-]\s*(20\d{2})(?!\d)/g)) add(Number(m[2]), Number(m[1]));
  for (const m of folded.matchAll(/(?<!\d)(20\d{2})\s*[/-]\s*(\d{1,2})(?![\d/])/g)) add(Number(m[1]), Number(m[2]));
  MONTHS.forEach((names, index) => {
    for (const name of names) {
      const at = new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])\\s*[,.\\-/]?\\s*(20\\d{2})`, 'gu');
      for (const m of folded.matchAll(at)) add(Number(m[1]), index + 1);
    }
  });
  return found;
}

function namesEmployee(folded: string, ctx: PayslipReadContext): boolean {
  const first = fold(ctx.firstName);
  const last = fold(ctx.lastName);
  if (first && last && folded.includes(first) && folded.includes(last)) return true;
  // An ID's last 4 digits at the end of a 5 to 9 digit run: the employee's own number, as a payslip prints it.
  return ctx.idNumberLast4 !== null && new RegExp(`(?<!\\d)\\d{1,5}${ctx.idNumberLast4}(?!\\d)`).test(folded);
}

/** Lines of the payslip's text (in reading rows) to the proposal. Pure. */
export function readPayslipLines(lines: readonly string[], ctx: PayslipReadContext): PayslipReading {
  const folded = lines.map(fold).filter((l) => l.length > 0);
  const whole = folded.join(' \n ');
  const months = monthsIn(whole);
  const readMonth = months.size === 1 ? [...months][0]! : null;
  const monthAgrees = months.size === 0 ? null : months.has(ctx.month);
  const employeeAgrees = namesEmployee(whole, ctx);
  const base = { readMonth, monthAgrees, employeeAgrees };
  if (folded.length === 0 || !isSupportedCurrency(ctx.currency)) return { status: 'NONE', netMinor: null, ...base };

  const currency: Currency = ctx.currency;
  const values = new Set<bigint>();
  for (const line of folded) {
    if (!NET_LABELS.some((label) => line.includes(label)) || NOT_NET.some((word) => line.includes(word))) continue;
    // The amounts on the label's row, labels' own digits (a month, a year) excluded.
    const withoutDates = line.replace(/(?<!\d)\d{1,2}\s*[./-]\s*20\d{2}(?!\d)/g, ' ').replace(/(?<!\d)20\d{2}(?!\d)/g, ' ');
    for (const canonical of amountsIn(withoutDates)) {
      try {
        const money = parseMoney(canonical, currency);
        if (money.minor > 0n) values.add(money.minor);
      } catch (err) {
        if (!(err instanceof MoneyParseError)) throw err;
      }
    }
  }
  if (values.size === 0) return { status: 'NONE', netMinor: null, ...base };
  if (values.size > 1) return { status: 'UNSURE', netMinor: null, ...base };
  return { status: 'READ', netMinor: [...values][0]!, ...base };
}

// ---- the pdfjs part --------------------------------------------------------------------------------------------------

function pdfjsAssets(): { standardFontDataUrl: string; cMapUrl: string } {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  return { standardFontDataUrl: `${join(root, 'standard_fonts')}/`, cMapUrl: `${join(root, 'cmaps')}/` };
}

interface TextItem {
  str: string;
  transform: number[];
  hasEOL?: boolean;
}

/** Items of one page into rows: the same baseline (within 3 units) is one row, left to right; rows top to bottom. */
export function rowsOfItems(items: ReadonlyArray<{ str: string; x: number; y: number }>): string[] {
  const sorted = items.filter((i) => i.str.trim().length > 0).sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Array<{ y: number; parts: Array<{ x: number; str: string }> }> = [];
  for (const item of sorted) {
    const row = rows.find((r) => Math.abs(r.y - item.y) <= 3);
    if (row) row.parts.push({ x: item.x, str: item.str });
    else rows.push({ y: item.y, parts: [{ x: item.x, str: item.str }] });
  }
  return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join(' '));
}

/**
 * The text layer of a PDF as rows, at most MAX_PAGES pages and MAX_LINES rows, in pdfjs without eval, fonts or a worker.
 * Every failure is a `PayslipReadError`; pdfjs's own messages (which can quote the file) are dropped.
 */
export async function extractPdfLines(bytes: Uint8Array): Promise<string[]> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PayslipReadError('timeout')), READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([read(bytes), deadline]);
  } catch (err) {
    if (err instanceof PayslipReadError) throw err;
    throw new PayslipReadError(err instanceof Error && err.name === 'PasswordException' ? 'encrypted' : 'unreadable');
  } finally {
    clearTimeout(timer);
  }
}

async function read(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const assets = pdfjsAssets();
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
    standardFontDataUrl: assets.standardFontDataUrl,
    cMapUrl: assets.cMapUrl,
    cMapPacked: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  try {
    const lines: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const items = (content.items as unknown as TextItem[]).filter((i) => typeof i.str === 'string' && Array.isArray(i.transform)).map((i) => ({ str: i.str, x: i.transform[4] ?? 0, y: i.transform[5] ?? 0 }));
      lines.push(...rowsOfItems(items));
      if (lines.length >= MAX_LINES) break;
    }
    return lines.slice(0, MAX_LINES);
  } finally {
    await doc.destroy();
  }
}
