import { describe, expect, it, vi } from 'vitest';
import { AI_SOURCES, REF_KINDS } from '../refKind';
import { forgetSiteAcquisition, keptSiteAcquisition, SITE_AI_SOURCES, SITE_REF_KINDS, siteAcquisitionOf, siteAcquisitionQuery, takeSiteAcquisition, withSiteAcquisition } from '../siteAcquisition';

/** MUT-2266 (ADR-703): the site's links into the portal, and the portal's tab-only keeping. */
function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

describe('site links into the portal', () => {
  it('carry the page, the site language as site_lang, the source and our campaign; enums only', () => {
    expect(siteAcquisitionQuery({ from: 'tool', tool: 'vat', lang: 'he', referral: { ref_kind: 'ai', ai_source: 'perplexity' }, campaign: 'mutaba3a-site-tool' })).toBe(
      'from=tool&tool=vat&site_lang=he&ref_kind=ai&ai_source=perplexity&utm_campaign=mutaba3a-site-tool',
    );
    expect(siteAcquisitionQuery({ from: 'home', lang: 'ar', referral: { ref_kind: 'search' }, campaign: 'a-stranger@example.com' })).toBe('from=home&site_lang=ar&ref_kind=search');
  });

  it('keep the link’s own query', () => {
    expect(withSiteAcquisition('https://app.example/signup?lang=en', { from: 'help', lang: 'en', referral: { ref_kind: 'direct' } })).toBe('https://app.example/signup?lang=en&from=help&site_lang=en&ref_kind=direct');
    expect(withSiteAcquisition('https://app.example', { from: 'blog', lang: 'ar', referral: { ref_kind: 'site' } })).toBe('https://app.example?from=blog&site_lang=ar&ref_kind=site');
  });

  it('use the same lists as the landing classifier (MUT-2265)', () => {
    expect([...SITE_REF_KINDS]).toEqual([...REF_KINDS]);
    expect([...SITE_AI_SOURCES]).toEqual([...AI_SOURCES]);
  });
});

describe('the portal keeps it for this tab only', () => {
  it('takes the parameters off the address, keeps the rest, and stores the validated shape', () => {
    const storage = memoryStorage();
    const history = { state: { k: 1 }, replaceState: vi.fn() };
    const kept = takeSiteAcquisition({ pathname: '/signup', search: '?lang=ar&from=tool&tool=vat&site_lang=ar&ref_kind=ai&ai_source=chatgpt&utm_source=chatgpt.com&utm_medium=x', hash: '#top' }, history, storage);
    expect(kept).toEqual({ from: 'tool', tool: 'vat', lang: 'ar', ref_kind: 'ai', ai_source: 'chatgpt' });
    expect(history.replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/signup?lang=ar#top');
    expect(keptSiteAcquisition(storage)).toEqual(kept);
    forgetSiteAcquisition(storage);
    expect(keptSiteAcquisition(storage)).toBeNull();
  });

  it('leaves a portal address’s own from and tool alone when the link isn’t from the site', () => {
    const history = { state: null, replaceState: vi.fn() };
    const storage = { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() };
    for (const search of ['?from=portal', '?preset=custom&from=2026-07&to=2026-09', '?tool=vat']) {
      expect(takeSiteAcquisition({ pathname: '/client-books', search, hash: '' }, history, storage)).toBeNull();
    }
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  it('a bad link stores nothing but still leaves the address clean; no parameters touch nothing', () => {
    const storage = memoryStorage();
    const history = { state: null, replaceState: vi.fn() };
    expect(takeSiteAcquisition({ pathname: '/', search: '?from=https%3A%2F%2Fevil.example&site_lang=ar&ref_kind=ai', hash: '' }, history, storage)).toBeNull();
    expect(storage.items.size).toBe(0);
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/');
    const untouched = { state: null, replaceState: vi.fn() };
    expect(takeSiteAcquisition({ pathname: '/signup', search: '?plan=firm', hash: '' }, untouched, storage)).toBeNull();
    expect(untouched.replaceState).not.toHaveBeenCalled();
  });

  it('a tampered stored value is re-validated, and storage that throws never breaks the sign-up', () => {
    const storage = memoryStorage();
    storage.setItem('mtb3a.siteAcquisition', JSON.stringify({ from: 'tool', lang: 'ar', ref_kind: 'ai', ai_source: 'evil', email: 'x@y.z' }));
    expect(keptSiteAcquisition(storage)).toEqual({ from: 'tool', lang: 'ar', ref_kind: 'ai' });
    storage.setItem('mtb3a.siteAcquisition', '{not json');
    expect(keptSiteAcquisition(storage)).toBeNull();
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
    expect(takeSiteAcquisition({ pathname: '/', search: '?from=home&site_lang=ar&ref_kind=direct', hash: '' }, { state: null, replaceState: vi.fn() }, throwing)).toEqual({ from: 'home', lang: 'ar', ref_kind: 'direct' });
    expect(keptSiteAcquisition(throwing)).toBeNull();
    expect(() => forgetSiteAcquisition(throwing)).not.toThrow();
  });

  it('reads an address the same way the site wrote it', () => {
    expect(siteAcquisitionOf('?from=answer&site_lang=he&ref_kind=social')).toEqual({ from: 'answer', lang: 'he', ref_kind: 'social' });
  });
});
