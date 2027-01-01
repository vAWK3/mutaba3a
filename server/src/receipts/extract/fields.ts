import { type Buyer, EMAIL, isCustomerLabel, isTableHeader, PHONE_NUMBER, REGISTRATION_NUMBER, startsBody } from './buyer.js';
import { companyIn } from './company.js';
import { isNotIssuer, isOwnName, labelledIssuer, sameName, soleCompany } from './issuer.js';
import { ALLOCATION, COMPANY, CUSTOMER, CUSTOMER_NUMBER, DATE_LABEL, DETAIL_SECTION, hasKeyword, NOT_TOTAL, NOT_VENDOR, PERSONAL_ID, PHONE, REGISTRATION, STREET, TABLE_COLUMN, TOTAL, VENDOR_PHONE_LABEL } from './keywords.js';
import { countMatches, foldForMatch, hasEmbeddedLatin } from './normalize.js';
import type { Row } from './types.js';

/**
 * MUT-441: the vendor's details on a receipt: registration no., phone, email, name. Pure. MUT-514: never from a
 * bill-to block's rows, and never a number that is the buyer's (`Buyer`), wherever on the receipt it is printed.
 */

export interface Reading<T> {
  value: T;
  rule: number;
  conf: number;
}

const ISRAELI_REGISTRATION_DIGITS = 9;

/**
 * An Israeli company (ח.פ) or dealer (ע.מ, עוסק מורשה) number: nine digits whose last is the Israeli ID check digit
 * (alternate digits doubled, a two-digit product summed, the total a multiple of 10). All zeros is not a number.
 */
export function isValidIsraeliRegistration(digits: string): boolean {
  if (!/^\d{9}$/.test(digits) || /^0+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < ISRAELI_REGISTRATION_DIGITS; i += 1) {
    const product = Number(digits[i]) * (i % 2 === 0 ? 1 : 2);
    sum += product > 9 ? product - 9 : product;
  }
  return sum % 10 === 0;
}

const RULE_REGISTRATION = 0.9;

/** An eight-digit dealer number is a nine-digit ID printed without its leading zero. */
const asRegistration = (raw: string) => raw.replace(/\D/g, '').padStart(ISRAELI_REGISTRATION_DIGITS, '0');

/** MUT-591: the numbers the receipt also labels as a person's ID: the first number after such a label. */
function personalIds(rows: readonly Row[]): Set<string> {
  const ids = rows.flatMap((row) =>
    PERSONAL_ID.flatMap((pattern) => {
      const label = pattern.exec(row.folded);
      const number = label ? row.folded.slice(label.index + label[0].length).match(REGISTRATION_NUMBER)?.[0] : undefined;
      return number ? [asRegistration(number)] : [];
    }),
  );
  return new Set(ids);
}

/**
 * A registration number after its label (on the label's row or the next), whose check digit holds. A failing one is no
 * answer. MUT-591: among several, the one printed on the issuer's own line, else the first that the receipt doesn't
 * also call a person's ID (an exempt dealer's only number is their ID, and is still read).
 */
export function readRegistration(rows: readonly Row[], buyer: Buyer, issuer: string | null = null): Reading<string> | null {
  const found: Array<{ digits: string; row: Row }> = [];
  scan: for (let i = 0; i < rows.length; i += 1) {
    if (!hasKeyword(rows[i]!.folded, REGISTRATION) || buyer.rows.has(rows[i]!)) continue;
    for (const row of [rows[i]!, rows[i + 1]].filter((r): r is Row => r !== undefined && !buyer.rows.has(r))) {
      const before = found.length;
      for (const match of row.text.matchAll(REGISTRATION_NUMBER)) {
        const digits = asRegistration(match[0]);
        if (!isValidIsraeliRegistration(digits)) continue;
        // MUT-514: the buyer's number where the vendor's is expected: whatever follows is a guess, unless another
        // registration label follows on the row (MUT-590: a placed layer puts the bill-to's and the vendor's side by side).
        if (!buyer.has(digits)) found.push({ digits, row });
        else if (!hasKeyword(foldForMatch(row.text.slice(match.index + match[0].length)), REGISTRATION)) break scan;
      }
      if (found.length > before) break;
    }
  }
  const personal = personalIds(rows);
  const onIssuerLine = (row: Row) => {
    const company = companyIn(row.text);
    return issuer !== null && company !== null && sameName(company, issuer);
  };
  const pick = found.find((f) => onIssuerLine(f.row)) ?? found.find((f) => !personal.has(f.digits)) ?? found[0];
  return pick ? { value: pick.digits, rule: RULE_REGISTRATION, conf: pick.row.conf } : null;
}

/** Nine digits, also printed in threes with a space or a dash between (`304 512 876`). */
const ALLOCATION_NUMBER = String.raw`\d{3}[ -]?\d{3}[ -]?\d{3}`;
/** What may sit between the label and its number: spaces and punctuation, never a word or another number. */
const ALLOCATION_GAP = String.raw`[\s:#.|\-–—]*`;
const AFTER_LABEL = new RegExp(`^${ALLOCATION_GAP}(${ALLOCATION_NUMBER})(?![\\d])`, 'u');
const ONLY_NUMBER = new RegExp(`^${ALLOCATION_GAP}(${ALLOCATION_NUMBER})${ALLOCATION_GAP}$`, 'u');
const RULE_ALLOCATION = 0.9;

/**
 * The number a label row gives: right after an allocation label (only spaces and punctuation between), or, on a
 * right-to-left row whose number box OCR put first, the number alone before it. Never a number further along the row:
 * an invoice that prints the label blank must not lend it its invoice, reference or registration number.
 */
function besideLabel(row: Row): string | null {
  for (const pattern of ALLOCATION) {
    for (const m of row.folded.matchAll(new RegExp(pattern.source, 'gu'))) {
      const after = AFTER_LABEL.exec(row.folded.slice(m.index + m[0].length));
      if (after) return after[1]!;
      const before = ONLY_NUMBER.exec(row.folded.slice(0, m.index));
      if (before) return before[1]!;
    }
  }
  return null;
}

/**
 * MUT-557 (D2): an Israeli tax invoice's allocation number: nine digits beside its label, or alone on the row under a
 * label that has none. Never a bare nine-digit number (a ח.פ or ע.מ looks the same), never one that shares its row with
 * other words or numbers below a blank label. A bill-to row is read like any other (ADR-246 amendment, 2026-11-12): the
 * number is the invoice's, and invoicing software often prints it in the customer box.
 */
export function readAllocationNumber(rows: readonly Row[]): Reading<string> | null {
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (!hasKeyword(row.folded, ALLOCATION)) continue;
    const own = besideLabel(row);
    if (own) return { value: own.replace(/\D/g, ''), rule: RULE_ALLOCATION, conf: row.conf };
    const next = rows[i + 1];
    const under = next ? ONLY_NUMBER.exec(next.folded) : null;
    if (under) return { value: under[1]!.replace(/\D/g, ''), rule: RULE_ALLOCATION, conf: next!.conf };
  }
  return null;
}

const PHONE_NUMBERS = new RegExp(PHONE_NUMBER.source, 'g');
const RULE_PHONE_LABELLED = 0.85;
const RULE_PHONE_BARE = 0.65;

/** The grand total under an item table: a total row with an amount, not a count line (`סה"כ פריטים`). */
function isTotalRow(row: Row): boolean {
  return hasKeyword(row.folded, TOTAL) && !hasKeyword(row.folded, NOT_TOTAL) && startsBody(row);
}

/**
 * MUT-630: the item body, where a phone is a billed line, never the vendor's: every row that starts a body (a money
 * row, an item table's header), and the rows from a table header to the last total row with an amount under it (a
 * wrapped header, a line's subtotal or an item named "Total" stay inside), or to the end when there is none. A footer
 * phone then goes with it: empty, never a billed line.
 */
function itemBody(rows: readonly Row[]): Set<Row> {
  const body = new Set(rows.filter(startsBody));
  for (let start = 0; start < rows.length; start += 1) {
    if (!isTableHeader(rows[start]!)) continue;
    const lastTotal = rows.slice(start + 1).findLastIndex(isTotalRow);
    const end = lastTotal >= 0 ? start + 1 + lastTotal : rows.length;
    for (const row of rows.slice(start, end)) body.add(row);
    start = Math.max(start, end - 1);
  }
  // MUT-637: a detail section a bill prints after its total, with no table header: its rows are billed lines too, unless
  // one is labelled as the vendor's own phone.
  const detail = rows.findIndex((row) => hasKeyword(row.folded, DETAIL_SECTION));
  if (detail >= 0) for (const row of rows.slice(detail)) if (!hasKeyword(row.folded, VENDOR_PHONE_LABEL)) body.add(row);
  return body;
}

/**
 * A phone number: one after a phone label first; else the first that looks like one, less sure. Never on a
 * registration row. MUT-514: once a labelled phone was the buyer's (in a bill-to block, or a number known as
 * theirs), no unlabelled one is offered: it could be anyone's. MUT-630: never from the item body (a billed line,
 * labelled `נייד` or not) or a customer-number row.
 */
export function readPhone(rows: readonly Row[], buyer: Buyer): Reading<string> | null {
  const body = itemBody(rows);
  let bare: Reading<string> | null = null;
  let buyerLabelled = false;
  for (const row of rows) {
    if (hasKeyword(row.folded, REGISTRATION) || hasKeyword(row.folded, CUSTOMER_NUMBER) || body.has(row)) continue;
    const labelled = hasKeyword(row.folded, PHONE);
    const matches = [...row.text.matchAll(PHONE_NUMBERS)];
    const match = buyer.rows.has(row) ? undefined : matches.find((m) => !buyer.has(m[0]));
    if (labelled && matches.length > 0 && !match) buyerLabelled = true;
    if (!match) continue;
    const value = match[0].trim().slice(0, 40);
    if (labelled) return { value, rule: RULE_PHONE_LABELLED, conf: row.conf };
    if (!bare && !match[0].startsWith('*')) bare = { value, rule: RULE_PHONE_BARE, conf: row.conf };
  }
  return buyerLabelled ? null : bare;
}

const EMAILS = new RegExp(EMAIL.source, 'g');
const RULE_EMAIL = 0.9;
const EMAIL_MAX_LENGTH = 254;

/**
 * The first email on the receipt, lower-cased. MUT-630: never on a bill-to row, never one known as the buyer's; and
 * once the buyer's showed outside a block, none after it, labelled or not: a platform's, an accountant's or the
 * buyer's own second address is printed the same way.
 */
export function readEmail(rows: readonly Row[], buyer: Buyer): Reading<string> | null {
  for (const row of rows) {
    if (buyer.rows.has(row)) continue;
    for (const match of row.text.matchAll(EMAILS)) {
      const value = match[0].toLowerCase();
      if (buyer.has(value)) return null;
      if (value.length <= EMAIL_MAX_LENGTH) return { value, rule: RULE_EMAIL, conf: row.conf };
    }
  }
  return null;
}

/** The vendor is one of the first rows: the shop's name heads the receipt. */
const VENDOR_ROWS = 4;
const VENDOR_MAX_LENGTH = 60;
const VENDOR_MAX_DIGIT_SHARE = 0.25;
const RULE_VENDOR = 0.7;
const RULE_VENDOR_COMPANY = 0.85;
const RULE_VENDOR_LABELLED = 0.9;
/** MUT-514 (O1): a street and house number between words (`הגפן 22 רמת גן`): an address line, not a name. */
const ADDRESS = /^[\p{L}"'.\s-]+\s\d{1,4}[\s,-]+[\p{L}"'.\s-]*\p{L}[\p{L}"'.\s-]*$/u;

/** A street word anywhere; the words-number-words shape only below the first row, where a shop's name (`Super 7 Market`) heads it. */
function looksLikeAddress(row: Row, first: boolean): boolean {
  return hasKeyword(row.folded, STREET) || (!first && ADDRESS.test(row.text) && !hasKeyword(row.folded, COMPANY));
}

function looksLikeName(row: Row): boolean {
  const compact = row.text.replace(/\s/g, '');
  const letters = countMatches(compact, /\p{L}/gu);
  const digits = countMatches(compact, /\d/g);
  if (letters < 2 || digits / compact.length > VENDOR_MAX_DIGIT_SHARE) return false;
  if (EMAIL.test(row.text) || PHONE_NUMBER.test(row.text)) return false;
  return ![NOT_VENDOR, REGISTRATION, PHONE, DATE_LABEL, TOTAL, NOT_TOTAL].some((set) => hasKeyword(row.folded, set));
}

const RULE_VENDOR_BESIDE_ADDRESSEE = 0.8;
const trimName = (text: string) => text.replace(/^[\s*=\-_#.:|]+|[\s*=\-_#:|]+$/g, '').trim();

/** What a part holds besides the addressee marker and its punctuation: nothing for a bare «לכבוד:». */
const withoutMarker = (folded: string) => CUSTOMER.reduce((text, pattern) => text.replace(new RegExp(pattern.source, 'gu'), ' '), folded).replace(/[\s:.\-/]+/g, '');

/** Where the first addressee marker starts in `text`, or -1. */
function markerStart(text: string): number {
  const starts = CUSTOMER.map((pattern) => text.search(new RegExp(pattern.source, 'iu'))).filter((i) => i >= 0);
  return starts.length > 0 ? Math.min(...starts) : -1;
}

/**
 * MUT-1792: a line that holds the addressee marker (`לכבוד: <customer>`) and also the vendor's name: the part that is not
 * the addressee. On placed boxes: any box but the one with the marker and, when that box is the bare marker, the box
 * under it (the addressee's); on one text line: the words before the marker. Only one with a company form (בע"מ, Ltd) counts.
 * Never a date, a number, an address or a name with Latin junk; null when the line holds only the addressee.
 */
function nameBesideAddressee(row: Row): { value: string } | null {
  if (!isCustomerLabel(row)) return null;
  const marker = row.parts.findIndex((part) => isCustomerLabel(part));
  const texts: string[] = [];
  if (row.parts.length > 1 && marker >= 0) {
    const skip = new Set([marker, ...(withoutMarker(row.parts[marker]!.folded) === '' ? [marker + 1] : [])]);
    row.parts.forEach((part, i) => {
      if (!skip.has(i)) texts.push(part.text);
    });
    const own = row.parts[marker]!.text;
    texts.push(own.slice(0, Math.max(markerStart(own), 0)));
  } else {
    texts.push(row.text.slice(0, Math.max(markerStart(row.text), 0)));
  }
  const names = texts.map(trimName).filter((text) => text.length > 0 && text.length <= VENDOR_MAX_LENGTH && !hasEmbeddedLatin(text));
  const found = names.map((value) => ({ value, row: { text: value, folded: foldForMatch(value), conf: row.conf, parts: [] } as Row })).filter(({ row: r }) => looksLikeName(r) && !looksLikeAddress(r, false));
  // Only a name with a company form (בע"מ, Ltd): a line beside the marker also holds titles and footers («מקור הופק ע"י …»).
  const pick = found.find(({ row: r }) => hasKeyword(r.folded, COMPANY));
  return pick ? { value: pick.value } : null;
}

/** MUT-591: a table's column headings (`תאריך … תיאור`): what is under them is data, never the shop's name. */
const isColumnHeadings = (row: Row) => hasKeyword(row.folded, DATE_LABEL) && hasKeyword(row.folded, TABLE_COLUMN);

/**
 * MUT-591: on a document its vendor's software made (`ownNames`: the profile's own, never the vendor's), the legal
 * issuer: the company under an issuer's label; else a company heading the document; else the only company it names,
 * when no name heads it or the one that does is part of the company's (a brand). An unrelated heading stays: the one
 * company may be a courier's or a customer's.
 */
export function readIssuer(rows: readonly Row[], buyer: Buyer, ownNames: readonly string[]): Reading<string> | null {
  const labelled = labelledIssuer(rows, ownNames);
  if (labelled) return { ...labelled, rule: RULE_VENDOR_LABELLED };
  const found = readVendor(rows, buyer);
  const top = found && !isOwnName(found.value, ownNames) && !rows.some((row) => row.text.includes(found.value) && isNotIssuer(row.folded)) ? found : null;
  if (top && companyIn(top.value) !== null) return top;
  const sole = soleCompany(rows, ownNames);
  return sole && (!top || sameName(sole.value, top.value)) ? { ...sole, rule: RULE_VENDOR_COMPANY } : top;
}

/**
 * The first of the top rows that reads as a name (not a title, a number, a date or a contact line); surer with a
 * company form. Never a bill-to row (MUT-514). MUT-631: never from the body (a money row or an item table's header
 * before any name: the shop's header was not read), and never a garbled name, nor a row under one.
 */
export function readVendor(rows: readonly Row[], buyer: Buyer): Reading<string> | null {
  for (const [i, row] of rows.slice(0, VENDOR_ROWS).entries()) {
    // MUT-1792: the vendor's name on the addressee marker's own line.
    const beside = buyer.rows.has(row) ? nameBesideAddressee(row) : null;
    if (beside) return { value: beside.value, rule: RULE_VENDOR_BESIDE_ADDRESSEE, conf: row.conf };
    // MUT-504: a top row longer than a name is two columns OCR joined; the rows under it are its address, not a name.
    if (row.text.length > VENDOR_MAX_LENGTH || startsBody(row) || isColumnHeadings(row)) return null;
    // MUT-514 (OV-8): a bill-to block or an address before any name: the name was not read, and a row under it would
    // be a guess (the customer's name, a project's).
    if (buyer.rows.has(row) || looksLikeAddress(row, i === 0)) return null;
    if (!looksLikeName(row)) continue;
    // MUT-631: OCR mixed Latin junk into the name (`נפט בעמ MAN אלדור`); a row under it (a branch, a slogan) is a guess.
    if (hasEmbeddedLatin(row.text)) return null;
    const value = row.text.replace(/^[\s*=\-_#.:|]+|[\s*=\-_#:|]+$/g, '').trim();
    if (!value) continue;
    const company = hasKeyword(row.folded, COMPANY);
    return { value, rule: company ? RULE_VENDOR_COMPANY : RULE_VENDOR, conf: row.conf };
  }
  return null;
}
