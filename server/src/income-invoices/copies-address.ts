import { randomInt } from 'node:crypto';
import { RECEIPTS_ADDRESS } from '../receipt-email/senders.js';

/**
 * MUT-1297 (ADR-458 decision 3): a Business profile's address for invoice copies, `inv-<12>@<receipts domain>`. The 12
 * characters come from an alphabet with no 0/o/1/l/i, so the address can be typed into a POS settings screen from a
 * phone (~59 bits: unguessable). The address is the credential; a local part is never issued twice (the table keeps
 * replaced ones).
 */

export const COPIES_LOCAL_PREFIX = 'inv-';
export const COPIES_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const COPIES_LOCAL_LENGTH = 12;
export const COPIES_LOCAL_PATTERN = /^inv-[a-hj-km-np-z2-9]{12}$/;

/** The receipts domain (mtb3a.cloud): the only domain copies mail arrives on. */
export const COPIES_DOMAIN = RECEIPTS_ADDRESS.slice(RECEIPTS_ADDRESS.indexOf('@') + 1);

export function newCopiesLocalPart(): string {
  let out = COPIES_LOCAL_PREFIX;
  for (let i = 0; i < COPIES_LOCAL_LENGTH; i++) out += COPIES_ALPHABET[randomInt(COPIES_ALPHABET.length)];
  return out;
}

/** The local part of a copies address (lower-cased), or null when the address is anything else. */
export function copiesLocalPartOf(address: string): string | null {
  const a = address.trim().toLowerCase();
  const at = a.lastIndexOf('@');
  if (at <= 0 || a.slice(at + 1) !== COPIES_DOMAIN) return null;
  const local = a.slice(0, at);
  return COPIES_LOCAL_PATTERN.test(local) ? local : null;
}

export const isCopiesAddress = (address: string): boolean => copiesLocalPartOf(address) !== null;

export const copiesAddressOf = (localPart: string): string => `${localPart}@${COPIES_DOMAIN}`;
