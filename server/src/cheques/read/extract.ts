import { amountsIn } from '../../receipts/extract/amounts.js';
import { isConfident, round2 } from '../../receipts/extract/confidence.js';
import { currenciesOn } from '../../receipts/extract/currency.js';
import { readDate } from '../../receipts/extract/dates.js';
import { foldForMatch, normalizeText } from '../../receipts/extract/normalize.js';
import { orderedRows } from '../../receipts/extract/rows.js';
import type { OcrLine, Row } from '../../receipts/extract/types.js';
import { parseCmc7, type Cmc7Reading } from './cmc7.js';

/**
 * MUT-1478 (epic MUT-1401, cheques.md C6): what a cheque photo says. The CMC-7 line first (number, bank, branch,
 * account), then the amount in digits, the date (post-dated is fine, so no window), the payee ("לפקודת", "pay to the
 * order of", «ادفعوا لأمر») and the drawer (the printed account-holder lines). Each field carries its confidence;
 * one under the receipts' threshold is left out, never suggested wrong. Pure: nothing it reads is logged.
 */

export interface ChequeField<T> {
  value: T;
  confidence: number;
}

export interface ChequeFields {
  number?: ChequeField<string> | undefined;
  bankCode?: ChequeField<string> | undefined;
  branch?: ChequeField<string> | undefined;
  account?: ChequeField<string> | undefined;
  /** Minor units of `currency`, a decimal string. */
  amountMinor?: ChequeField<string> | undefined;
  currency?: ChequeField<string> | undefined;
  date?: ChequeField<string> | undefined;
  payeeName?: ChequeField<string> | undefined;
  drawerName?: ChequeField<string> | undefined;
}

export type ChequeFieldName = keyof ChequeFields;
/** The fields the AI fallback fills when OCR misses one (AC 2). The names are left to the person. */
export const REQUIRED_CHEQUE_FIELDS = ['number', 'bankCode', 'branch', 'account', 'amountMinor', 'date'] as const satisfies readonly ChequeFieldName[];

const PAYEE_LABEL = /(?:לפקודת|לפקודה|pay\s+to\s+the\s+order\s+of|pay\s+to|ادفعوا\s+لأمر|ادفعو\s+لأمر|ادفعوا\s+لامر|لأمر|لامر)\s*[:\-]?\s*(.*)$/iu;
/** Rows that are the cheque's furniture, never a name. */
const FURNITURE = /(?:שיק|בנק|סניף|חשבון|פקודת|ש"ח|שקל|₪|ils|nis|cheque|check|bank|branch|account|pay\b|order|date|תאריך|شيك|بنك|فرع|حساب|تاريخ|المبلغ|شيكل|شيقل|ادفعوا)/iu;
const CMC7_SYMBOLS = /[⑆⑇⑈⑉]/u;

const NAME_MIN = 2;
const NAME_MAX = 60;
const RULE = { micr: 1, amountLabelled: 0.88, amountBare: 0.7, payee: 0.85, drawer: 0.65, date: 1 } as const;

const field = <T>(value: T, confidence: number): ChequeField<T> | undefined => (isConfident(confidence) ? { value, confidence: round2(confidence) } : undefined);

/** The MICR line among the OCR lines: the best-read one that parses. */
function micrOf(lines: readonly OcrLine[]): { reading: Cmc7Reading; line: OcrLine } | null {
  let best: { reading: Cmc7Reading; line: OcrLine; score: number } | null = null;
  for (const line of lines) {
    const reading = parseCmc7(line.text);
    if (!reading) continue;
    const score = Object.keys(reading.confidence).length * 10 + line.conf;
    if (!best || score > best.score) best = { reading, line, score };
  }
  return best;
}

function cleanName(raw: string): string | null {
  const value = raw
    .replace(CMC7_SYMBOLS, ' ')
    .replace(/[*_=<>|]+/g, ' ')
    .replace(/\d[\d.,]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const letters = (value.match(/\p{L}/gu) ?? []).length;
  return letters >= NAME_MIN && value.length <= NAME_MAX ? value : null;
}

function readPayee(rows: readonly Row[]): { row: Row; field: ChequeField<string> } | null {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const match = PAYEE_LABEL.exec(row.text);
    if (!match) continue;
    // The name follows the label on its row, or opens the next row when the label stands alone.
    const own = cleanName(match[1] ?? '');
    const value = own ?? (rows[i + 1] && !FURNITURE.test(rows[i + 1]!.folded) ? cleanName(rows[i + 1]!.text) : null);
    const made = value ? field(value, RULE.payee * row.conf) : undefined;
    if (made) return { row, field: made };
  }
  return null;
}

function readAmount(rows: readonly Row[]): { row: Row; minor: bigint; labelled: boolean } | null {
  let best: { row: Row; minor: bigint; labelled: boolean; decimal: boolean } | null = null;
  for (const row of rows) {
    const named = currenciesOn(row).supported.length > 0 || /\*\s*\d/.test(row.text);
    for (const a of amountsIn(row.text, 2)) {
      // A bare integer is an amount only when its row names a currency or is starred; a date's day or a bank code isn't.
      if (!a.decimal && !named) continue;
      const better = !best || (named && !best.labelled) || (named === best.labelled && a.minor > best.minor);
      if (better) best = { row, minor: a.minor, labelled: named, decimal: a.decimal };
    }
  }
  return best;
}

function readDrawer(rows: readonly Row[], payee: Row | null): ChequeField<string> | undefined {
  for (const row of rows) {
    if (row === payee || FURNITURE.test(row.folded) || /\d{3,}/.test(row.text)) continue;
    const value = cleanName(row.text);
    if (value) return field(value, RULE.drawer * row.conf);
  }
  return undefined;
}

export function extractCheque(input: { lines: readonly OcrLine[] }): ChequeFields {
  const micr = micrOf(input.lines);
  const rest = input.lines.filter((l) => l !== micr?.line);
  const rows = orderedRows(rest);
  const out: ChequeFields = {};

  if (micr) {
    const { reading, line } = micr;
    const own = (v: number | undefined) => (v === undefined ? 0 : v * line.conf * RULE.micr);
    if (reading.number) out.number = field(reading.number, own(reading.confidence.number));
    if (reading.bankCode) out.bankCode = field(reading.bankCode, own(reading.confidence.bankCode));
    if (reading.branch) out.branch = field(reading.branch, own(reading.confidence.branch));
    if (reading.account) out.account = field(reading.account, own(reading.confidence.account));
  }

  const amount = readAmount(rows);
  if (amount) {
    const made = field(amount.minor.toString(), (amount.labelled ? RULE.amountLabelled : RULE.amountBare) * amount.row.conf);
    if (made) {
      out.amountMinor = made;
      // The currency a cheque names is the one beside its amount; a cheque naming none is in shekels.
      const named = currenciesOn(amount.row).supported;
      out.currency = named.length === 1 ? field(named[0]!, 0.9 * amount.row.conf) : field('ILS', 0.7);
    }
  }

  const date = readDate(rows, null);
  if (date) {
    const made = field(date.iso, Math.min(date.rule, RULE.date) * date.conf);
    if (made) out.date = made;
  }

  const payee = readPayee(rows);
  if (payee) out.payeeName = payee.field;
  const drawer = readDrawer(rows, payee?.row ?? null);
  if (drawer) out.drawerName = drawer;

  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as ChequeFields;
}

/** The required fields (AC 2) this read left empty. */
export function missingRequired(fields: ChequeFields): ChequeFieldName[] {
  return REQUIRED_CHEQUE_FIELDS.filter((name) => !fields[name]);
}

const CHEQUE_CUES = /(?:שיק|לפקודת|פקודת|cheque|check|pay\s+to|شيك|ادفعوا|لأمر)/iu;

/**
 * AC 10: whether these OCR lines are a cheque: a CMC-7 line, plus a cheque cue (its title or "pay to the order of") or
 * a bank-shaped layout (a date and an amount). Exported for the email intake (MUT-1483).
 */
export function isCheque(lines: readonly OcrLine[]): boolean {
  const micr = micrOf(lines);
  if (!micr || !micr.reading.bankCode || !micr.reading.account) return false;
  const text = foldForMatch(normalizeText(lines.filter((l) => l !== micr.line).map((l) => l.text).join('\n')));
  if (CHEQUE_CUES.test(text)) return true;
  const rows = orderedRows(lines.filter((l) => l !== micr.line));
  return readDate(rows, null) !== null && readAmount(rows) !== null;
}
