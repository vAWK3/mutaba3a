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
/**
 * MUT-2242: on top of the profile's hour, a day's cap per person and per account (payer), so several profiles under one
 * person do not multiply the reach. A send written with inline consent (an address nobody agreed for yet) counts
 * `inlineConsentWeight` times against the person's cap.
 */
export const DOCUMENT_SEND_POLICY = { perProfilePerHour: 60, perPersonPerDay: 200, perAccountPerDay: 400, inlineConsentWeight: 2 } as const;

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

/**
 * MUT-1739 (epic MUT-713, ADR-513): a view link for Malafat acting as the person. It opens a "copy" of one document and
 * records nothing (no copy index: copy 0 is the original), so it signs its own domain and has its own path. It works
 * ten minutes; Malafat opens it and never stores it.
 */
export const DOCUMENT_VIEW_LINK_TTL_SECONDS = 10 * 60;

export interface DocumentViewLinkParts {
  organizationId: string;
  documentId: string;
  /** Seconds since the epoch. */
  expiresAt: number;
}

export function documentViewLinkSignature(pepper: string, parts: DocumentViewLinkParts): string {
  return createHmac('sha256', pepper).update(`document-view-link:${parts.organizationId}:${parts.documentId}:${parts.expiresAt}`).digest('base64url').slice(0, SIGNATURE_LENGTH);
}

export function documentViewLinkPath(pepper: string, parts: DocumentViewLinkParts): string {
  return `/v1/document-views/${parts.organizationId}/${parts.documentId}/${parts.expiresAt}/${documentViewLinkSignature(pepper, parts)}`;
}

/** The expiry (epoch seconds) of a view link made at `now`. */
export function viewLinkExpiryOf(now: Date): number {
  return Math.floor(now.getTime() / 1000) + DOCUMENT_VIEW_LINK_TTL_SECONDS;
}

export function checkDocumentViewLink(pepper: string, parts: DocumentViewLinkParts, signature: string, now: Date): LinkCheck {
  const expected = Buffer.from(documentViewLinkSignature(pepper, parts));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'invalid';
  return parts.expiresAt * 1000 < now.getTime() ? 'expired' : 'ok';
}
