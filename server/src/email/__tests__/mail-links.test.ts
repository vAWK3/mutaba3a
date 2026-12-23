import { describe, expect, it } from 'vitest';
import { mailSendId, portalPathOf, readLinkToken, safePortalPath, taggedLink } from '../mail-links.js';

/** MUT-2052 (ADR-745): the tagged links of campaign mail: they lead to a page of the portal, whatever is done to them. */
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const PORTAL = 'https://app.example.test';
const SEND = mailSendId('product-news', '2026-12', '11111111-1111-4111-8111-111111111111');
const tokenOf = (url: string) => url.slice(`${PORTAL}/go/`.length);
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

describe('a tagged link', () => {
  it('is a /go page of the portal, and reads back to its send, link and path', () => {
    const url = taggedLink(`${PORTAL}/`, PEPPER, SEND, 2, '/p/x/expenses?view=receipts#top');
    expect(url).toMatch(/^https:\/\/app\.example\.test\/go\/[\w-]+\.2\.[\w-]+\.[\w-]+$/);
    expect(readLinkToken(PEPPER, tokenOf(url))).toEqual({ path: '/p/x/expenses?view=receipts#top', click: { sendId: SEND, link: 2 } });
  });

  it('a changed signature, send, link or path still leads to its safe path and names no click', () => {
    const [send, link, path, signature] = tokenOf(taggedLink(PORTAL, PEPPER, SEND, 1, '/capture')).split('.') as [string, string, string, string];
    const other = mailSendId('product-news', '2026-12', '22222222-2222-4222-8222-222222222222');
    for (const token of [
      `${send}.${link}.${path}.${b64('nope')}`,
      `${send}.${link}.${path}.`,
      `${send}.${link}.${path}`,
      `${send}.${link}.${path}.${signature}.x`,
      `${b64(other)}.${link}.${path}.${signature}`,
      `${send}.2.${path}.${signature}`,
      `${send}.0.${path}.${signature}`,
    ]) {
      expect(readLinkToken(PEPPER, token), token).toEqual({ path: '/capture', click: null });
    }
    expect(readLinkToken(PEPPER, `${send}.${link}.${b64('/reports')}.${signature}`)).toEqual({ path: '/reports', click: null });
    expect(readLinkToken('another-pepper-with-at-least-32-chars!', `${send}.${link}.${path}.${signature}`)).toEqual({ path: '/capture', click: null });
  });

  it.each(['', '.', '...', 'garbage', '%%%', `a.1.${b64('capture')}.b`, `a.1.${b64('https://evil.com')}.b`, `a.1.${b64('//evil.com')}.b`])('a token that carries no portal path leads to / (%j)', (token) => {
    expect(readLinkToken(PEPPER, token)).toEqual({ path: '/', click: null });
  });

  it('cannot be made for a path off the portal, a bad link number or a bad send id', () => {
    expect(() => taggedLink(PORTAL, PEPPER, SEND, 1, '//evil.com')).toThrow();
    expect(() => taggedLink(PORTAL, PEPPER, SEND, 0, '/capture')).toThrow();
    expect(() => taggedLink(PORTAL, PEPPER, 'x', 1, '/capture')).toThrow();
  });
});

describe('safePortalPath', () => {
  it.each(['//evil.com', '/\\evil.com', '\\\\evil.com', 'https://evil.com', 'javascript:alert(1)', 'evil.com', '', ' /capture', '/\t/evil.com', '/\n/evil.com', '/%2F%2Fevil.com', '/%2fevil.com', '/%5Cevil.com', '/..//evil.com', '/.//evil.com', '/x/..//evil.com', '/%', '/go/another-token', '/%67o/another-token', `/${'a'.repeat(1_000)}`])('refuses %j', (path) => {
    expect(safePortalPath(path)).toBeNull();
  });

  it.each(['/', '/capture', '/p/1/expenses?view=receipts', '/reports#money', '/start/client?from=https://evil.com', '/a%20b', '/goals'])('keeps %j', (path) => {
    expect(safePortalPath(path)).toBe(path);
  });
});

describe('what a mail may tag, and the send id', () => {
  it('only a page on the portal’s own origin', () => {
    expect(portalPathOf(PORTAL, `${PORTAL}/capture?x=1`)).toBe('/capture?x=1');
    for (const href of ['https://example.test/capture', 'http://app.example.test/capture', 'https://app.example.test.evil.com/', 'mailto:a@b.test', 'nonsense']) expect(portalPathOf(PORTAL, href), href).toBeNull();
  });

  it('is a UUID, the same for the same mail, campaign and person, and different for any other', () => {
    expect(SEND).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(mailSendId('product-news', '2026-12', '11111111-1111-4111-8111-111111111111')).toBe(SEND);
    expect(mailSendId('product-news', '2027-01', '11111111-1111-4111-8111-111111111111')).not.toBe(SEND);
    expect(mailSendId('weekly-guide', '2026-12', '11111111-1111-4111-8111-111111111111')).not.toBe(SEND);
  });
});
