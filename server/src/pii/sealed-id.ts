import { createHmac } from 'node:crypto';
import { TokenBox } from '../jurisdictions/index.js';
import type { SealedIdNumber } from '../repositories/ports.js';

/**
 * MUT-1406 (ADR-474 d3, after ADR-396 d2): a person's ID or passport number at rest, for every table that keeps one
 * (payroll's employees, a business profile's tax identity). Sealed with TokenBox under the caller's key and box context;
 * a keyed digest (HMAC-SHA256 under the session pepper and the caller's digest context) for exact matching; the last 4
 * for lists. The contexts keep one table's seals and digests useless in another. Never logged. Pure, apart from the crypto.
 */

export const ID_NUMBER_TYPES = ['IL_ID', 'PASSPORT'] as const;
export type IdNumberType = (typeof ID_NUMBER_TYPES)[number];

export interface IdNumber {
  type: IdNumberType;
  /** Normalised: an Israeli ID is 9 digits (left-padded); a passport number is A–Z and 0–9. */
  value: string;
}

export interface SealedIdContexts {
  /** TokenBox's context (key derivation), e.g. `mutaba3a/payroll-pii/v1`. */
  box: string;
  /** The digest's domain separator, e.g. `payroll-id`. */
  digest: string;
}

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

export function digestIdIn(context: string, pepper: string, id: IdNumber): string {
  return createHmac('sha256', pepper).update(`${context}\u0000${id.type}\u0000${id.value}`).digest('hex');
}

/** Seals and opens ID numbers under one pair of contexts. One instance per use per server (the key comes from config). */
export class SealedIdVault {
  private readonly box: TokenBox;

  constructor(
    secret: string,
    private readonly pepper: string,
    private readonly contexts: SealedIdContexts,
  ) {
    this.box = new TokenBox(secret, contexts.box);
  }

  /** The three columns for `id`, or all null to clear it. */
  columns(id: IdNumber | null): SealedIdNumber {
    if (!id) return { idNumberSealed: null, idNumberDigest: null, idNumberLast4: null };
    return { idNumberSealed: this.box.seal(`${id.type}:${id.value}`), idNumberDigest: this.digest(id), idNumberLast4: last4(id) };
  }

  /** The full number from its sealed column; null when there is none or it doesn't open (a rotated key, another context). */
  open(sealed: string | null): IdNumber | null {
    if (!sealed) return null;
    const plain = this.box.open(sealed);
    const at = plain?.indexOf(':') ?? -1;
    if (!plain || at < 0) return null;
    const type = plain.slice(0, at) as IdNumberType;
    return (ID_NUMBER_TYPES as readonly string[]).includes(type) ? { type, value: plain.slice(at + 1) } : null;
  }

  digest(id: IdNumber): string {
    return digestIdIn(this.contexts.digest, this.pepper, id);
  }
}

/** MUT-1406: a business profile's ID number (the tax identity), under PROFILE_PII_KEY. */
export const PROFILE_PII_CONTEXT = 'mutaba3a/profile-pii/v1';
export const PROFILE_ID_DIGEST_CONTEXT = 'profile-id';

export function profileIdVault(secret: string, pepper: string): SealedIdVault {
  return new SealedIdVault(secret, pepper, { box: PROFILE_PII_CONTEXT, digest: PROFILE_ID_DIGEST_CONTEXT });
}
