import { createHmac } from 'node:crypto';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import type { SealedIdNumber } from '../repositories/ports.js';

/**
 * MUT-992 (ADR-393 d2): an employee's ID or passport number. Sealed with TokenBox before it reaches the database
 * (PAYROLL_PII_KEY, context `mutaba3a/payroll-pii/v1`), with a keyed digest (HMAC-SHA256 under the session pepper,
 * context `payroll-id`) for uniqueness per profile and bulk matching, and the last 4 for lists. Never logged.
 * Pure, apart from the crypto.
 */

export const ID_NUMBER_TYPES = ['IL_ID', 'PASSPORT'] as const;
export type IdNumberType = (typeof ID_NUMBER_TYPES)[number];

export interface IdNumber {
  type: IdNumberType;
  /** Normalised: an Israeli ID is 9 digits (left-padded); a passport number is A–Z and 0–9. */
  value: string;
}

export const PAYROLL_PII_CONTEXT = 'mutaba3a/payroll-pii/v1';
const DIGEST_CONTEXT = 'payroll-id';
const PASSPORT_MAX = 20;
const PASSPORT_MIN = 5;
const IL_ID_LENGTH = 9;

/** The Israeli ID check digit (Luhn-like over 9 digits). */
export function isValidIlId(digits: string): boolean {
  if (!/^\d{9}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < IL_ID_LENGTH; i++) {
    const step = Number(digits[i]) * ((i % 2) + 1);
    sum += step > 9 ? step - 9 : step;
  }
  return sum % 10 === 0 && digits !== '000000000';
}

export type ParseIdResult = { ok: true; id: IdNumber } | { ok: false; reason: 'ID_NUMBER_INVALID' };

/**
 * Reads what a person typed. Spaces and dashes are dropped. An Israeli ID (the default for digits only) is up to 9
 * digits, padded and check-digit tested; a passport number is 5 to 20 letters and digits, upper-cased, no check digit.
 */
export function parseIdNumber(raw: string, type?: IdNumberType): ParseIdResult {
  const compact = raw.replace(/[\s-]/g, '').toUpperCase();
  const kind: IdNumberType = type ?? (/^\d+$/.test(compact) ? 'IL_ID' : 'PASSPORT');
  if (kind === 'IL_ID') {
    if (!/^\d{1,9}$/.test(compact)) return { ok: false, reason: 'ID_NUMBER_INVALID' };
    const padded = compact.padStart(IL_ID_LENGTH, '0');
    return isValidIlId(padded) ? { ok: true, id: { type: 'IL_ID', value: padded } } : { ok: false, reason: 'ID_NUMBER_INVALID' };
  }
  if (!/^[A-Z0-9]+$/.test(compact) || compact.length < PASSPORT_MIN || compact.length > PASSPORT_MAX) return { ok: false, reason: 'ID_NUMBER_INVALID' };
  return { ok: true, id: { type: 'PASSPORT', value: compact } };
}

export const last4 = (id: IdNumber): string => id.value.slice(-4);

/** The digest a profile's uniqueness and the bulk match (MUT-997) compare: never reversible without the pepper. */
export function digestId(pepper: string, id: IdNumber): string {
  return createHmac('sha256', pepper).update(`${DIGEST_CONTEXT}\u0000${id.type}\u0000${id.value}`).digest('hex');
}

/** Seals and opens ID numbers. One instance per server (the key comes from config). */
export class IdNumberVault {
  private readonly box: TokenBox;

  constructor(
    secret: string,
    private readonly pepper: string,
  ) {
    this.box = new TokenBox(secret, PAYROLL_PII_CONTEXT);
  }

  /** The three columns for `id`, or all null to clear it. */
  columns(id: IdNumber | null): SealedIdNumber {
    if (!id) return { idNumberSealed: null, idNumberDigest: null, idNumberLast4: null };
    return { idNumberSealed: this.box.seal(`${id.type}:${id.value}`), idNumberDigest: digestId(this.pepper, id), idNumberLast4: last4(id) };
  }

  /** The full number from its sealed column; null when there is none or it doesn't open (a rotated key). */
  open(sealed: string | null): IdNumber | null {
    if (!sealed) return null;
    const plain = this.box.open(sealed);
    const at = plain?.indexOf(':') ?? -1;
    if (!plain || at < 0) return null;
    const type = plain.slice(0, at) as IdNumberType;
    return (ID_NUMBER_TYPES as readonly string[]).includes(type) ? { type, value: plain.slice(at + 1) } : null;
  }

  digest(id: IdNumber): string {
    return digestId(this.pepper, id);
  }
}
