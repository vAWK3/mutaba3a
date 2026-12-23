import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * MUT-2052 (epic MUT-2048, ADR-745): the tagged links of campaign mail. A link is `<portal>/go/<token>`, a path of the
 * portal itself, so a phone with the app opens it in the app. The token is
 * `<send id>.<link id>.<path>.<signature>` (base64url parts), signed over the first three with its own derived key, as the
 * one-click unsubscribe is. It names a send, never a person or an address, and it can only ever lead to a page of the portal.
 */
const PURPOSE = 'mail-link:v1';
const PATH_MAX = 1_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LINK_ID = /^[1-9]\d{0,2}$/;
/** Never a real host: only there to resolve a relative path the way a browser does. */
const BASE = 'https://portal.invalid';
const keys = new Map<string, Buffer>();

export const MAIL_LINK_PAGE = '/go/';

function signatureOf(pepper: string, sendId: string, linkId: string, path: string): Buffer {
  let key = keys.get(pepper);
  if (!key) {
    key = Buffer.from(hkdfSync('sha256', pepper, 'mtb3a', PURPOSE, 32));
    keys.set(pepper, key);
  }
  return createHmac('sha256', key).update(`${PURPOSE}:${sendId}:${linkId}:${path}`).digest();
}

const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64url');
const decode = (part: string | undefined) => (part ? Buffer.from(part, 'base64url').toString('utf8') : '');
/** Two slashes (or a slash and a backslash) at the start read as another host. */
const namesAHost = (path: string) => /^\/[/\\]/.test(path);

/**
 * The path as a browser would open it on the portal, or null when it is not one: another origin in any spelling
 * (`//x`, `/\x`, `https://x`, `/%2F%2Fx`, `/..//x`), a control character, or a tagged link again (a loop).
 */
export function safePortalPath(path: string): string | null {
  // eslint-disable-next-line no-control-regex
  if (!path.startsWith('/') || namesAHost(path) || path.length > PATH_MAX || /[\u0000-\u0020\u007f\\]/.test(path)) return null;
  let resolved: URL;
  let decoded: string;
  try {
    resolved = new URL(path, BASE);
    decoded = decodeURIComponent(resolved.pathname);
  } catch {
    return null;
  }
  if (resolved.origin !== BASE || namesAHost(resolved.pathname) || namesAHost(decoded) || decoded.startsWith(MAIL_LINK_PAGE)) return null;
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

/**
 * The id of one mail to one person, the same every time it is asked: a send that is retried must carry the same body
 * (the provider refuses a reused idempotency key with another one), and its links are in the body.
 */
export function mailSendId(mail: string, campaign: string, userId: string): string {
  const hex = createHash('sha256').update(`mail-send:v1:${mail}:${campaign}:${userId}`).digest('hex');
  // An RFC 9562 version 8 (custom) UUID.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The tagged URL of `path` for one send. `link` is the link's place in the mail, from 1. Throws on a path that is not the portal's: a caller bug. */
export function taggedLink(portalOrigin: string, pepper: string, sendId: string, link: number, path: string): string {
  const safe = safePortalPath(path);
  const linkId = String(link);
  if (!safe || !LINK_ID.test(linkId) || !UUID.test(sendId)) throw new Error('a tagged mail link needs a send id, a link number from 1 and a portal path');
  return `${portalOrigin.replace(/\/+$/, '')}${MAIL_LINK_PAGE}${encode(sendId)}.${linkId}.${encode(safe)}.${signatureOf(pepper, sendId, linkId, safe).toString('base64url')}`;
}

/** `href` when it is a page of the portal: its path; anything else (the website, a store, mailto) is null and stays as it is. */
export function portalPathOf(portalOrigin: string, href: string): string | null {
  try {
    const url = new URL(href);
    return url.origin === new URL(portalOrigin).origin ? safePortalPath(`${url.pathname}${url.search}${url.hash}`) : null;
  } catch {
    return null;
  }
}

export interface ReadMailLink {
  /** Where to go: the token's path when it is a safe one, else `/`. */
  path: string;
  /** What was clicked; null when the signature does not hold (then nothing may be recorded). */
  click: { sendId: string; link: number } | null;
}

/** Reads a token of any shape; never throws. */
export function readLinkToken(pepper: string, token: string): ReadMailLink {
  const parts = token.split('.');
  const [sendPart, linkId = '', pathPart, signature] = parts;
  const raw = decode(pathPart);
  const path = safePortalPath(raw);
  if (!path) return { path: '/', click: null };
  const sendId = decode(sendPart);
  if (parts.length !== 4 || !signature || !UUID.test(sendId) || !LINK_ID.test(linkId)) return { path, click: null };
  const given = Buffer.from(signature, 'base64url');
  const expected = signatureOf(pepper, sendId, linkId, raw);
  const valid = given.length === expected.length && timingSafeEqual(given, expected);
  return { path, click: valid ? { sendId, link: Number(linkId) } : null };
}
