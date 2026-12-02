import { randomInt } from 'node:crypto';

/**
 * MUT-580 (ADR-374): a partner's share code for /join/<code>. Ten characters of Crockford base32 (no I, L, O, U): 50
 * bits, unguessable for a link anyone may pass on, short enough to read out. A public code, not a credential: rotation
 * is the control.
 */
export const PARTNER_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const PARTNER_CODE_LENGTH = 10;
const CODE_SHAPE = new RegExp(`^[${PARTNER_CODE_ALPHABET}]{${PARTNER_CODE_LENGTH}}$`);

export function generatePartnerCode(): string {
  let code = '';
  for (let i = 0; i < PARTNER_CODE_LENGTH; i++) code += PARTNER_CODE_ALPHABET[randomInt(0, PARTNER_CODE_ALPHABET.length)];
  return code;
}

/**
 * The stored spelling of what a person typed or a link carried: upper case, spaces and dashes dropped, and Crockford's
 * look-alikes read as digits (O → 0, I and L → 1). Null when it can't be a code, so a bad one is never looked up.
 */
export function normalizePartnerCode(raw: string): string | null {
  const code = raw.trim().toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return CODE_SHAPE.test(code) ? code : null;
}
