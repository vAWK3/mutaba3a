import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * MUT-981 (epic MUT-977, ADR draft E; extends ADR-384's per-mail HMAC with a scope): the way out of one accountant's
 * messages by email. The token names one person and one accountant: `<base64url(userId:accountantUserId)>.<signature>`,
 * HMAC-SHA256 over `acct-msg-mute:v1:<userId>:<accountantUserId>` with a key derived (HKDF) from the session pepper. It
 * can only mute that one accountant for that one person, never anything else, so the same token serves the mail-off
 * page (in the link's fragment) and the one-click List-Unsubscribe URL. It never expires (an unsubscribe must keep
 * working); rotating the pepper voids the links already sent.
 */
const PURPOSE = 'acct-msg-mute:v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const keys = new Map<string, Buffer>();

function signatureOf(pepper: string, userId: string, accountantUserId: string): Buffer {
  let key = keys.get(pepper);
  if (!key) {
    key = Buffer.from(hkdfSync('sha256', pepper, 'mtb3a', PURPOSE, 32));
    keys.set(pepper, key);
  }
  return createHmac('sha256', key).update(`${PURPOSE}:${userId}:${accountantUserId}`).digest();
}

export function muteToken(pepper: string, userId: string, accountantUserId: string): string {
  return `${Buffer.from(`${userId}:${accountantUserId}`, 'utf8').toString('base64url')}.${signatureOf(pepper, userId, accountantUserId).toString('base64url')}`;
}

/** The person and the accountant a token names, or null for anything else (never throws). */
export function verifyMuteToken(pepper: string, token: string): { userId: string; accountantUserId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [userId, accountantUserId, ...rest] = Buffer.from(parts[0], 'base64url').toString('utf8').split(':');
  if (rest.length > 0 || !userId || !accountantUserId || !UUID.test(userId) || !UUID.test(accountantUserId)) return null;
  const given = Buffer.from(parts[1], 'base64url');
  const expected = signatureOf(pepper, userId, accountantUserId);
  return given.length === expected.length && timingSafeEqual(given, expected) ? { userId, accountantUserId } : null;
}

/** The page link (token in the fragment, so it never reaches a server log) and the RFC 8058 one-click headers. */
export function muteLinks(origin: string, pepper: string, userId: string, accountantUserId: string): { offLink: string; headers: Record<string, string> } {
  const base = origin.replace(/\/+$/, '');
  const token = muteToken(pepper, userId, accountantUserId);
  return {
    offLink: `${base}/mail-off?mail=accountant-messages#${token}`,
    headers: { 'List-Unsubscribe': `<${base}/v1/mail-preferences/accountant-messages/unsubscribe?token=${token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
