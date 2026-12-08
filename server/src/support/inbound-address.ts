import { createHash, randomBytes } from 'node:crypto';
import { COPIES_DOMAIN } from '../income-invoices/copies-address.js';

/**
 * MUT-1242 (epic MUT-1238, ADR-477, plan D15): the support desk's two addresses on the inbound mail domain (mtb3a.cloud,
 * the Cloudflare Worker's): `support@` opens a thread, and `reply+<token>@` answers one. The token is 128 bits of
 * randomness; only its SHA-256 is stored, on the thread, and it rides in the `Reply-To` of the staff reply mail.
 */
export const SUPPORT_ADDRESS = `support@${COPIES_DOMAIN}`;
const REPLY_LOCAL = /^reply\+([0-9a-f]{32})$/;

export type SupportRecipient = { kind: 'open' } | { kind: 'reply'; token: string };

/** What a RCPT TO means to the desk, or null when it is not a desk address. */
export function supportRecipientOf(address: string): SupportRecipient | null {
  const a = address.trim().toLowerCase();
  const at = a.lastIndexOf('@');
  if (at <= 0 || a.slice(at + 1) !== COPIES_DOMAIN) return null;
  const local = a.slice(0, at);
  if (local === 'support') return { kind: 'open' };
  const token = REPLY_LOCAL.exec(local)?.[1];
  return token ? { kind: 'reply', token } : null;
}

export const newReplyToken = (): string => randomBytes(16).toString('hex');
export const hashReplyToken = (token: string): string => createHash('sha256').update(token).digest('hex');
export const replyAddressOf = (token: string): string => `reply+${token}@${COPIES_DOMAIN}`;
