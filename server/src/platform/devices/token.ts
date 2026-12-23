import { randomBytes, randomInt } from 'node:crypto';
import type { ApiKeyEnvironment } from '../../auth/api-key.js';
import { sessionDigest } from '../../auth/sessions.js';

/**
 * MUT-1176: a partner device's two secrets, stored only as HMACs under the session pepper.
 *
 *   the pairing code  8 characters of Crockford base32 (40 bits), shown XXXX-XXXX, 10 minutes, one use
 *   the token         mid_<live|test>_<prefix8>_<secret43>, answered once, when the code is used
 */
export const DEVICE_POLICY = {
  codeMinutes: 10,
  /** A device unused this long, or this old, pairs again (Q5). */
  idleDays: 90,
  absoluteDays: 365,
  /** Devices and open codes on one profile. */
  maxPerProfile: 50,
} as const;

const TOKEN_RE = /^mid_(live|test)_([a-z0-9]{8})_[A-Za-z0-9_-]{43}$/;
const PREFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 8;

const pick = (alphabet: string, length: number) => Array.from({ length }, () => alphabet[randomInt(0, alphabet.length)]).join('');

export function isPartnerDeviceToken(value: string): boolean {
  return value.startsWith('mid_');
}

export function parsePartnerDeviceToken(value: string): { environment: ApiKeyEnvironment; prefix: string } | null {
  const match = TOKEN_RE.exec(value);
  return match ? { environment: match[1] as ApiKeyEnvironment, prefix: match[2]! } : null;
}

export function generatePartnerDeviceToken(environment: ApiKeyEnvironment, pepper: string): { token: string; prefix: string; tokenHash: string } {
  const prefix = pick(PREFIX_ALPHABET, 8);
  const token = `mid_${environment}_${prefix}_${randomBytes(32).toString('base64url')}`;
  return { token, prefix, tokenHash: deviceTokenHash(pepper, token) };
}

export const deviceTokenHash = (pepper: string, token: string) => sessionDigest(pepper, `partner-device:${token}`);
const codeDigestOf = (pepper: string, code: string) => sessionDigest(pepper, `partner-device-code:${code}`);

export function generatePairingCode(pepper: string): { code: string; codeDigest: string } {
  const code = pick(CODE_ALPHABET, CODE_LENGTH);
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, codeDigest: codeDigestOf(pepper, code) };
}

/** The digest of a code as typed (case, spaces, dashes, and O, I, L for 0, 1, 1); null when it can't be one. */
export function digestOfTypedCode(pepper: string, raw: string): string | null {
  const code = raw.trim().toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return code.length === CODE_LENGTH && [...code].every((ch) => CODE_ALPHABET.includes(ch)) ? codeDigestOf(pepper, code) : null;
}
