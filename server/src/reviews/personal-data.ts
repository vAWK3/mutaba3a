/**
 * MUT-2257 (ADR-661 §7): no customer data in a review item. Titles, bodies, options, notes and file names are refused
 * when they carry an e-mail address, a phone number, an Israeli ID number (valid check digit), an IBAN (valid mod 97) or
 * a card number (valid Luhn). The check digits keep amounts, dates, percentages and invoice numbers from tripping it.
 * The match itself is never returned or logged: only which field and which kind.
 */
export type PersonalDataKind = 'email' | 'phone' | 'israeli_id' | 'iban' | 'card';

export interface PersonalDataHit {
  field: string;
  kind: PersonalDataKind;
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[\p{L}]{2,}/u;
/** +972 / 00972 or another international number, or an Israeli number written with its leading 0. */
const INTERNATIONAL_PHONE = /(?:\+|\b00)\d{1,3}[\s-]?(?:\(?\d{1,4}\)?[\s-]?){2,4}\d{2,4}\b/;
const IL_PHONE = /(?<![\d.,])0(?:5\d|7\d|[2-4]|[89])[\s-]?\d{3}[\s-]?\d{4}(?![\d.,])/;
/** A run of digits, with single spaces or dashes between groups (how IDs and cards are written). */
const DIGIT_RUN = /(?<!\d[.,]|[\d/])\d(?:[ -]?\d)*(?![\d/]|[.,]\d)/g;
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/g;

/** Arabic-Indic and Persian digits read as ASCII, so a number can't slip past in another script. */
function asciiDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** The Israeli ID check digit (also the company number's): weights 1,2,1,2..., digits of each product summed, mod 10. */
export function isIsraeliId(digits: string): boolean {
  if (!/^\d{9}$/.test(digits) || /^0+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const p = Number(digits[i]) * ((i % 2) + 1);
    sum += p > 9 ? p - 9 : p;
  }
  return sum % 10 === 0;
}

export function isLuhn(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function isIban(candidate: string): boolean {
  const s = candidate.replace(/ /g, '');
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

/** Which kind of personal data the text carries, or null. */
export function personalDataIn(raw: string): PersonalDataKind | null {
  const text = asciiDigits(raw.normalize('NFKC'));
  if (EMAIL.test(text)) return 'email';
  for (const m of text.toUpperCase().matchAll(IBAN)) if (isIban(m[0])) return 'iban';
  const runs = [...text.matchAll(DIGIT_RUN)].map((m) => m[0].replace(/[ -]/g, ''));
  // A card first: its groups of four would otherwise read as an international number.
  if (runs.some(isLuhn)) return 'card';
  if (INTERNATIONAL_PHONE.test(text) || IL_PHONE.test(text)) return 'phone';
  if (runs.some(isIsraeliId)) return 'israeli_id';
  return null;
}

/** The first field (in the order given) that carries personal data, or null. */
export function findPersonalData(fields: ReadonlyArray<readonly [field: string, text: string | null | undefined]>): PersonalDataHit | null {
  for (const [field, text] of fields) {
    if (!text) continue;
    const kind = personalDataIn(text);
    if (kind) return { field, kind };
  }
  return null;
}
