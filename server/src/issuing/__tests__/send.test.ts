import { describe, expect, it } from 'vitest';
import { checkDocumentLink, documentLinkPath, documentLinkSignature, documentLinkUrl, DOCUMENT_LINK_TTL_MS, linkExpiryOf } from '../send.js';

const parts = { organizationId: '11111111-1111-4111-8111-111111111111', documentId: '22222222-2222-4222-8222-222222222222', copyIndex: 3, expiresAt: 1_800_000_000 };
const before = new Date((parts.expiresAt - 10) * 1000);

describe('document links (MUT-1435)', () => {
  it('verifies its own signature and refuses any change to a part, another pepper or a short signature', () => {
    const sig = documentLinkSignature('pepper-a', parts);
    expect(checkDocumentLink('pepper-a', parts, sig, before)).toBe('ok');
    expect(checkDocumentLink('pepper-b', parts, sig, before)).toBe('invalid');
    expect(checkDocumentLink('pepper-a', { ...parts, copyIndex: 4 }, sig, before)).toBe('invalid');
    expect(checkDocumentLink('pepper-a', { ...parts, documentId: '33333333-3333-4333-8333-333333333333' }, sig, before)).toBe('invalid');
    expect(checkDocumentLink('pepper-a', { ...parts, expiresAt: parts.expiresAt + 1 }, sig, before)).toBe('invalid');
    expect(checkDocumentLink('pepper-a', parts, sig.slice(1), before)).toBe('invalid');
  });

  it('expires after its time and still says so only for a genuine signature', () => {
    const sig = documentLinkSignature('pepper-a', parts);
    expect(checkDocumentLink('pepper-a', parts, sig, new Date((parts.expiresAt + 1) * 1000))).toBe('expired');
    expect(checkDocumentLink('pepper-a', parts, 'x'.repeat(32), new Date((parts.expiresAt + 1) * 1000))).toBe('invalid');
  });

  it('is valid for 30 days from now, as a path and as a url', () => {
    const now = new Date('2026-12-09T10:00:00Z');
    expect(linkExpiryOf(now) * 1000 - now.getTime()).toBe(DOCUMENT_LINK_TTL_MS);
    expect(DOCUMENT_LINK_TTL_MS).toBe(30 * 86_400_000);
    expect(documentLinkPath('p', parts)).toMatch(/^\/v1\/document-links\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/3\/1800000000\/[A-Za-z0-9_-]{32}$/);
    expect(documentLinkUrl('https://app.example.test/', 'p', parts).startsWith('https://app.example.test/v1/document-links/')).toBe(true);
  });
});
