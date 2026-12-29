import { createHmac, timingSafeEqual } from 'node:crypto';
import { docTypeName, documentNumberLabel, type DocumentLanguage } from './labels.js';
import type { IssuedDocType } from './types.js';

/**
 * MUT-1436: the text of a document SMS: business name, document kind and number, and a short link. Never an amount.
 * Kept within SMS_MAX_SEGMENTS: the business name is cut (with …) before anything else is.
 */
export const SMS_MAX_SEGMENTS = 2;
/** Characters one segment holds, single and joined: GSM-7 (plain ASCII here) or UCS-2 (Hebrew, Arabic). */
const GSM = { single: 160, joined: 153 } as const;
const UCS2 = { single: 70, joined: 67 } as const;

/** Plain ASCII without the characters the GSM-7 alphabet spends two on (or lacks): else the text is UCS-2. */
const GSM_PLAIN = /^[\x20-\x7e\n]*$/;
const GSM_ESCAPED = /[\^{}\\[\]~|]/;

export function smsSegments(text: string): number {
  const size = GSM_PLAIN.test(text) && !GSM_ESCAPED.test(text) ? GSM : UCS2;
  const length = [...text].length;
  return length <= size.single ? 1 : Math.ceil(length / size.joined);
}

export function smsDocumentText(input: { language: DocumentLanguage; businessName: string; docType: IssuedDocType; number: number; rulesVersion?: string; link: string }): string {
  const label = `${docTypeName(input.language, input.docType, input.rulesVersion)} ${documentNumberLabel(input.docType, input.number)}`;
  const build = (name: string) => `${name}: ${label}\n${input.link}`;
  let name = input.businessName.trim();
  while (name.length > 1 && smsSegments(build(name)) > SMS_MAX_SEGMENTS) name = `${name.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  return build(name);
}

/** The short link: org and document ids as 22-character base64url, the copy, the expiry and a 16-character signature. */
const b64 = (uuid: string): string => Buffer.from(uuid.replace(/-/g, ''), 'hex').toString('base64url');
const unb64 = (s: string): string | null => {
  const hex = Buffer.from(s, 'base64url').toString('hex');
  return hex.length === 32 ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : null;
};
const SHORT_SIGNATURE_LENGTH = 16;

export interface ShortLinkParts {
  organizationId: string;
  documentId: string;
  copyIndex: number;
  /** Seconds since the epoch. */
  expiresAt: number;
}

function shortSignature(pepper: string, p: ShortLinkParts): string {
  return createHmac('sha256', pepper).update(`short-link:${p.organizationId}:${p.documentId}:${p.copyIndex}:${p.expiresAt}`).digest('base64url').slice(0, SHORT_SIGNATURE_LENGTH);
}

export function shortLinkToken(pepper: string, p: ShortLinkParts): string {
  return `${b64(p.organizationId)}${b64(p.documentId)}${p.copyIndex.toString(36)}.${p.expiresAt.toString(36)}.${shortSignature(pepper, p)}`;
}

/** The parts of a token whose signature is ours, else null (never says which part was wrong). */
export function readShortLinkToken(pepper: string, token: string): ShortLinkParts | null {
  const m = /^([A-Za-z0-9_-]{22})([A-Za-z0-9_-]{22})([0-9a-z]{1,4})\.([0-9a-z]{1,8})\.([A-Za-z0-9_-]{16})$/.exec(token);
  if (!m) return null;
  const organizationId = unb64(m[1]!);
  const documentId = unb64(m[2]!);
  if (!organizationId || !documentId) return null;
  const parts: ShortLinkParts = { organizationId, documentId, copyIndex: parseInt(m[3]!, 36), expiresAt: parseInt(m[4]!, 36) };
  const expected = Buffer.from(shortSignature(pepper, parts));
  const given = Buffer.from(m[5]!);
  return given.length === expected.length && timingSafeEqual(given, expected) ? parts : null;
}
