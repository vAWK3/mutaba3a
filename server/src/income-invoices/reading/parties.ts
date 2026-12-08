import { buyerOf, customerRows, EMAIL, normalizeIdentifier, PHONE_NUMBER, REGISTRATION_NUMBER } from '../../receipts/extract/buyer.js';
import { isValidIsraeliRegistration, type Reading } from '../../receipts/extract/fields.js';
import {
  CUSTOMER, DATE_LABEL, EMAIL_LABEL, hasKeyword, NOT_CUSTOMER, NOT_VENDOR, PHONE, REGISTRATION, STREET, SUBTOTAL, TOTAL, VAT,
} from '../../receipts/extract/keywords.js';
import { foldForMatch } from '../../receipts/extract/normalize.js';
import type { Row } from '../../receipts/extract/types.js';
import type { OwnIdentity } from './types.js';

/**
 * MUT-507: who an invoice issued elsewhere was made out to, from its bill-to block (`customerRows`, MUT-514), and the
 * seller check. `buyerOf` gives the block's numbers; the customer's name is read here, conservatively: the text after
 * the bill-to label on its row, else the one row under a label that ends its row, and only when that text is a name
 * (letters, no digits, no address, contact, registration, date or money words). Anything else is null, never a guess.
 * Pure.
 */

const RULE_NAME_ON_LABEL_ROW = 0.85;
const RULE_NAME_UNDER_LABEL = 0.8;
const RULE_BLOCK_REGISTRATION = 0.85;
const REGISTRATION_DIGITS = 9;
const MAX_NAME_WORDS = 8;
const MIN_NAME_LETTERS = 2;
/** A name shorter than this (folded, as words) is too short to say a bill names this profile. */
const MIN_OWN_NAME_LENGTH = 3;

const PHONE_NUMBERS = new RegExp(PHONE_NUMBER.source, 'g');
const NOT_A_NAME = [...REGISTRATION, ...PHONE, ...EMAIL_LABEL, ...STREET, ...DATE_LABEL, ...TOTAL, ...SUBTOTAL, ...VAT, ...CUSTOMER, ...NOT_VENDOR];
/** What may sit between a label and the name after it. */
const LEADING_PUNCTUATION = /^[\s:：\-–—|.,;]+/u;
const TRAILING_PUNCTUATION = /[\s:：\-–—|.,;]+$/u;
const NON_CUSTOMER = NOT_CUSTOMER.map((pattern) => new RegExp(pattern.source, 'gu'));

/** The first bill-to block: its label row and the rows under it that still belong to it, in reading order. */
function firstBlock(rows: readonly Row[]): Row[] {
  const block = customerRows(rows);
  const start = rows.findIndex((row) => block.has(row));
  if (start < 0) return [];
  const out: Row[] = [];
  for (let i = start; i < rows.length && block.has(rows[i]!); i += 1) out.push(rows[i]!);
  return out;
}

function isName(text: string): boolean {
  const folded = foldForMatch(text);
  if (/\d/.test(text) || EMAIL.test(text) || hasKeyword(folded, NOT_A_NAME)) return false;
  if ((text.match(/\p{L}/gu)?.length ?? 0) < MIN_NAME_LETTERS) return false;
  return text.split(/\s+/).length <= MAX_NAME_WORDS;
}

/** What the label row prints after its last bill-to label, when folding kept the text's length (so the cut is exact). */
function afterLabel(row: Row): string | null {
  if (row.folded.length !== row.text.length) return null;
  const folded = NON_CUSTOMER.reduce((text, pattern) => text.replace(pattern, (m) => ' '.repeat(m.length)), row.folded);
  let end = -1;
  for (const pattern of CUSTOMER) {
    for (const match of folded.matchAll(new RegExp(pattern.source, 'gu'))) end = Math.max(end, match.index + match[0].length);
  }
  if (end < 0) return null;
  const rest = row.text.slice(end).replace(LEADING_PUNCTUATION, '').replace(TRAILING_PUNCTUATION, '');
  return rest || null;
}

function readName(block: readonly Row[]): Reading<string> | null {
  const [label, under] = block;
  if (!label) return null;
  const onLabel = afterLabel(label);
  if (onLabel !== null) return isName(onLabel) ? { value: onLabel, rule: RULE_NAME_ON_LABEL_ROW, conf: label.conf } : null;
  if (!under) return null;
  const text = under.text.replace(TRAILING_PUNCTUATION, '');
  return isName(text) ? { value: text, rule: RULE_NAME_UNDER_LABEL, conf: under.conf } : null;
}

/** The first registration number in the block whose Israeli check digit holds (a phone number is never one). */
function readBlockRegistration(block: readonly Row[]): Reading<string> | null {
  for (const row of block) {
    for (const match of row.text.replace(PHONE_NUMBERS, ' ').matchAll(REGISTRATION_NUMBER)) {
      const digits = match[0].replace(/\D/g, '').padStart(REGISTRATION_DIGITS, '0');
      if (isValidIsraeliRegistration(digits)) return { value: digits, rule: RULE_BLOCK_REGISTRATION, conf: row.conf };
    }
  }
  return null;
}

export interface BilledTo {
  name: Reading<string> | null;
  registrationNo: Reading<string> | null;
}

/** The first bill-to block's name and registration number. */
export function readBilledTo(rows: readonly Row[]): BilledTo {
  const block = firstBlock(rows);
  return { name: readName(block), registrationNo: readBlockRegistration(block) };
}

/** A name as words for matching: folded, quotes dropped (`בע"מ` is `בעמ`), anything else between letters a space. */
export function nameKey(name: string): string {
  return foldForMatch(name).replace(/['"`׳״]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const containsWords = (text: string, words: string) => ` ${text} `.includes(` ${words} `);

/**
 * MUT-507 (seller check): the issuer is not this profile (neither its registration number nor its name), and a bill-to
 * block names this profile (a registration number in it, or one of its names as whole words). Such a document is a
 * supplier's bill to this business, never its income. With nothing known about the profile it is never true.
 */
export function isBillToYou(input: { rows: readonly Row[]; issuerName: string | null; issuerRegistration: string | null; own: OwnIdentity }): boolean {
  const ownRegistrations = new Set(input.own.registrationNumbers.map(normalizeIdentifier).filter(Boolean));
  const ownNames = input.own.names.map(nameKey).filter((name) => name.length >= MIN_OWN_NAME_LENGTH);
  const issuerIsUs =
    (input.issuerRegistration !== null && ownRegistrations.has(normalizeIdentifier(input.issuerRegistration))) ||
    (input.issuerName !== null && ownNames.some((name) => containsWords(nameKey(input.issuerName!), name)));
  if (issuerIsUs) return false;
  const buyer = buyerOf(input.rows);
  const byRegistration = [...ownRegistrations].some((registration) => buyer.has(registration));
  const byName = [...buyer.rows].some((row) => ownNames.some((name) => containsWords(nameKey(row.text), name)));
  return byRegistration || byName;
}
