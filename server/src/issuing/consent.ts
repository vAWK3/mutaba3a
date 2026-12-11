/**
 * MUT-1184 (§18ב): a customer's consent to receive documents digitally. Pure helpers; the rows live in the issuing store.
 * A consent is kept per contact (an E.164 phone or a lowercased email), so a walk-in buyer's consent needs no customer.
 */
export type ConsentContactKind = 'PHONE' | 'EMAIL';
export type ConsentState = 'GIVEN' | 'WITHDRAWN';

export interface NormalizedContact {
  kind: ConsentContactKind;
  contact: string;
}

export interface ConsentRow {
  id: string;
  state: ConsentState;
  recordedAt: Date;
}

/** Country calling codes the server can normalize a local number for (the profile's country). */
const CALLING_CODE: Readonly<Record<string, string>> = { IL: '972' };
const E164 = /^\+[1-9][0-9]{7,14}$/;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
export const MAX_CONTACT_LENGTH = 254;

/** An E.164 phone, or null. Local numbers (a leading 0) take the profile country's code; anything else must carry its own. */
function normalizePhone(raw: string, country: string): string | null {
  const code = CALLING_CODE[country];
  const stripped = raw.trim().replace(/[\s\-().]/g, '');
  if (!/^\+?[0-9]+$/.test(stripped)) return null;
  let digits = stripped;
  if (stripped.startsWith('+')) digits = stripped;
  else if (stripped.startsWith('00')) digits = `+${stripped.slice(2)}`;
  else if (stripped.startsWith('0') && code) digits = `+${code}${stripped.slice(1)}`;
  else if (code && stripped.startsWith(code)) digits = `+${stripped}`;
  else return null;
  if (!E164.test(digits)) return null;
  // Israeli numbers are +972 and 8 or 9 national digits.
  if (digits.startsWith('+972') && !/^\+972[0-9]{8,9}$/.test(digits)) return null;
  return digits;
}

/**
 * MUT-1436: a mobile number a text can reach: Israeli and Palestinian mobiles are +9725x (050..059) with eight more digits.
 * A landline (02, 03, 04, 08, 09, 07x) is not one.
 */
export function isMobilePhone(e164: string): boolean {
  return /^\+9725[0-9]{8}$/.test(e164);
}

export function normalizeContact(input: { phone: string } | { email: string }, country: string): NormalizedContact | null {
  if ('phone' in input) {
    const contact = normalizePhone(input.phone, country);
    return contact ? { kind: 'PHONE', contact } : null;
  }
  const contact = input.email.trim().toLowerCase();
  return contact.length <= MAX_CONTACT_LENGTH && EMAIL.test(contact) ? { kind: 'EMAIL', contact } : null;
}

/** The latest row by recordedAt, then id; null with no rows. */
export function currentConsent<T extends ConsentRow>(rows: readonly T[]): T | null {
  return rows.reduce<T | null>((best, r) => (!best || r.recordedAt.getTime() > best.recordedAt.getTime() || (r.recordedAt.getTime() === best.recordedAt.getTime() && r.id > best.id) ? r : best), null);
}
