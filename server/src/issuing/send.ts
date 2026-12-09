import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * MUT-1435: sending an issued document to a customer by email. The mail carries a link to the document's PDF, never the
 * file: it stays small and deliverable, and stops working on its own. The link is stateless: its signature is
 * HMAC-SHA256(session pepper, profile, document, copy, expiry), so nothing about it is stored and rotating the pepper turns
 * every link off (as it does for statement links, INFRA.md).
 */

/** How long a link in a sent mail works. */
export const DOCUMENT_LINK_TTL_DAYS = 30;
export const DOCUMENT_LINK_TTL_MS = DOCUMENT_LINK_TTL_DAYS * 24 * 60 * 60 * 1000;

/** Sends one profile may make per hour (a replay of the same Idempotency-Key counts too). */
export const DOCUMENT_SEND_POLICY = { perProfilePerHour: 60 } as const;

const SIGNATURE_LENGTH = 32;

export interface DocumentLinkParts {
  organizationId: string;
  documentId: string;
  copyIndex: number;
  /** Seconds since the epoch. */
  expiresAt: number;
}

export function documentLinkSignature(pepper: string, parts: DocumentLinkParts): string {
  return createHmac('sha256', pepper)
    .update(`document-link:${parts.organizationId}:${parts.documentId}:${parts.copyIndex}:${parts.expiresAt}`)
    .digest('base64url')
    .slice(0, SIGNATURE_LENGTH);
}

export function documentLinkPath(pepper: string, parts: DocumentLinkParts): string {
  return `/v1/document-links/${parts.organizationId}/${parts.documentId}/${parts.copyIndex}/${parts.expiresAt}/${documentLinkSignature(pepper, parts)}`;
}

/** The link in the mail: the API's public path on the portal's origin. */
export function documentLinkUrl(origin: string, pepper: string, parts: DocumentLinkParts): string {
  return `${origin.replace(/\/+$/, '')}${documentLinkPath(pepper, parts)}`;
}

/** The expiry a link made at `now` carries. */
export function linkExpiryOf(now: Date): number {
  return Math.floor((now.getTime() + DOCUMENT_LINK_TTL_MS) / 1000);
}

export type LinkCheck = 'ok' | 'expired' | 'invalid';

/** Constant-time; a link past its expiry is `expired` only when its signature was ours. */
export function checkDocumentLink(pepper: string, parts: DocumentLinkParts, signature: string, now: Date): LinkCheck {
  const expected = Buffer.from(documentLinkSignature(pepper, parts));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'invalid';
  return parts.expiresAt * 1000 < now.getTime() ? 'expired' : 'ok';
}
