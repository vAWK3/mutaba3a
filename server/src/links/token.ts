import { createHmac } from 'node:crypto';

/**
 * MUT-2010 (from MUT-665's statement links): the token of a public link whose row the owner keeps. The token is
 * derived from the link's own id with the session pepper and never stored, so the owner can copy the same link again
 * while a database leak reveals no URL; the row keeps only its digest (auth/sessions.ts `sessionDigest`). A revoked
 * link's id is never reused, so a new link always gets a new token. Rotating the pepper turns every such link off,
 * as it signs everyone out (INFRA.md).
 *
 * Users: statement links (`statement-link:`, `/s`), quote links (`quote-link:`, `/q`, MUT-2010), business paper links
 * (`business-paper-link:`, `/bp`, MUT-2012).
 */

export const LINK_TOKEN_LENGTH = 22;

/** base64url(HMAC-SHA256(pepper, purpose + ":" + id)), 22 characters (132 bits). */
export function linkToken(pepper: string, purpose: string, linkId: string): string {
  return createHmac('sha256', pepper).update(`${purpose}:${linkId}`).digest('base64url').slice(0, LINK_TOKEN_LENGTH);
}

/** The token travels in the fragment, so it never reaches a server log; the page posts it to the API. */
export function linkUrl(origin: string, path: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${path}#${token}`;
}

/** A link token is 22 base64url characters; anything else is answered as unknown without a lookup. */
export function isLinkToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(token);
}
