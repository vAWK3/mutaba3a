import { israeliBankByCode } from '../../banking/israeli-banks.js';
import { normalizeDigits } from '../../receipts/extract/normalize.js';

/**
 * MUT-1478 (epic MUT-1401): the CMC-7 line along the foot of an Israeli cheque (Bank of Israel standard 501). The OCR
 * service prints its special symbols as anything (`⑈ ⑆ < > : ; = ?`), so the line is read as digit groups split by any
 * run of non-digits. The field order is `number · bank (2) · branch (3) · account`, to be confirmed on the accountant's
 * real samples (CMC7_LAYOUT is the one place it lives). Pure: nothing it reads is logged.
 */

export interface Cmc7Layout {
  numberDigits: readonly [number, number];
  bankDigits: number;
  branchDigits: number;
  accountDigits: readonly [number, number];
}

export const CMC7_LAYOUT: Cmc7Layout = { numberDigits: [6, 8], bankDigits: 2, branchDigits: 3, accountDigits: [6, 10] };

/** A digit-ish line: at least this share of its non-space characters are digits or CMC-7 symbols. */
const MIN_DIGIT_SHARE = 0.7;
const MIN_LINE_DIGITS = 16;
const MAX_LINE_DIGITS = 32;

export interface Cmc7Reading {
  number?: string;
  bankCode?: string;
  branch?: string;
  account?: string;
  /** 0..1 per field read. */
  confidence: { number?: number; bankCode?: number; branch?: number; account?: number };
}

/** OCR reads a CMC-7 zero as O and a one as I or l; only on a line that is otherwise digits. */
const LOOK_ALIKES: Record<string, string> = { O: '0', o: '0', I: '1', l: '1' };

function digitsOnly(text: string): string {
  return text.replace(/[OoIl]/g, (c) => LOOK_ALIKES[c]!);
}

/** Whether the line is plausibly the MICR line, by its digits alone. */
export function looksLikeCmc7(text: string): boolean {
  const flat = normalizeDigits(text).replace(/\s+/g, '');
  if (!flat) return false;
  const body = digitsOnly(flat);
  const digits = body.replace(/\D/g, '').length;
  if (digits < MIN_LINE_DIGITS || digits > MAX_LINE_DIGITS) return false;
  const letters = (body.match(/\p{L}/gu) ?? []).length;
  return (body.length - letters) / body.length >= MIN_DIGIT_SHARE;
}

const within = (value: string, [min, max]: readonly [number, number]) => value.length >= min && value.length <= max;

/** The groups of digits, longest-account-first layouts aside: `null` when the line is not a MICR line. */
export function parseCmc7(text: string, layout: Cmc7Layout = CMC7_LAYOUT): Cmc7Reading | null {
  if (!looksLikeCmc7(text)) return null;
  const cleaned = digitsOnly(normalizeDigits(text));
  const groups = cleaned.split(/[^0-9]+/).filter(Boolean);
  const bankBranch = layout.bankDigits + layout.branchDigits;
  let reading: Cmc7Reading | null = null;

  if (groups.length >= 4) {
    // number · bank · branch · account (a trailing transaction code of one or two digits is ignored).
    const [number, bank, branch, ...rest] = groups as [string, string, string, ...string[]];
    const account = rest.find((g) => g.length > 2) ?? '';
    reading = fromParts(number, bank, branch, account, 0.95, layout);
  } else if (groups.length === 3 && groups[1]!.length === bankBranch) {
    reading = fromParts(groups[0]!, groups[1]!.slice(0, layout.bankDigits), groups[1]!.slice(layout.bankDigits), groups[2]!, 0.92, layout);
  } else if (groups.length === 2 && groups[1]!.length >= bankBranch + layout.accountDigits[0]) {
    const tail = groups[1]!;
    reading = fromParts(groups[0]!, tail.slice(0, layout.bankDigits), tail.slice(layout.bankDigits, bankBranch), tail.slice(bankBranch), 0.8, layout);
  } else if (groups.length === 1) {
    // No separators survived: cut by the layout's widths. Weakest, and only when the digits fit it exactly.
    const all = groups[0]!;
    const numberLen = layout.numberDigits[1];
    const accountLen = all.length - numberLen - bankBranch;
    if (within(all.slice(numberLen + bankBranch), layout.accountDigits) && accountLen === all.length - numberLen - bankBranch) {
      reading = fromParts(all.slice(0, numberLen), all.slice(numberLen, numberLen + layout.bankDigits), all.slice(numberLen + layout.bankDigits, numberLen + bankBranch), all.slice(numberLen + bankBranch), 0.65, layout);
    }
  }
  if (!reading) return null;
  return Object.keys(reading.confidence).length > 0 ? reading : null;
}

function fromParts(number: string, bank: string, branch: string, account: string, base: number, layout: Cmc7Layout): Cmc7Reading {
  const out: Cmc7Reading = { confidence: {} };
  if (within(number, layout.numberDigits)) {
    out.number = number;
    out.confidence.number = base;
  }
  if (bank.length === layout.bankDigits) {
    out.bankCode = bank;
    // A bank this product doesn't list is still a bank: a code the list lacks is accepted, with less trust.
    out.confidence.bankCode = israeliBankByCode(bank) ? base : Math.min(base, 0.7);
  }
  if (branch.length === layout.branchDigits) {
    out.branch = branch;
    out.confidence.branch = base;
  }
  if (within(account, layout.accountDigits)) {
    out.account = account;
    out.confidence.account = base;
  }
  return out;
}
