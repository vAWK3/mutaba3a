import { describe, expect, it } from 'vitest';
import { classifyReferral, referralFromBrowser } from '../refKind';

const own = 'site.example';
const from = (referrerHost: string, utmSource = '') => classifyReferral({ referrerHost, utmSource, ownHost: own });

describe('classifyReferral (MUT-2265)', () => {
  it.each([
    ['chatgpt.com', 'chatgpt'],
    ['chat.openai.com', 'chatgpt'],
    ['www.perplexity.ai', 'perplexity'],
    ['gemini.google.com', 'gemini'],
    ['copilot.microsoft.com', 'copilot'],
    ['claude.ai', 'claude'],
    ['poe.com', 'other'],
  ])('the referrer %s is an AI assistant: %s', (host, source) => {
    expect(from(host)).toEqual({ ref_kind: 'ai', ai_source: source });
  });

  it.each([
    ['chatgpt.com', 'chatgpt'],
    ['perplexity', 'perplexity'],
    ['gemini', 'gemini'],
    ['copilot', 'copilot'],
    ['claude.ai', 'claude'],
  ])('utm_source=%s says it is %s even when the assistant sent no referrer', (utm, source) => {
    expect(from('', utm)).toEqual({ ref_kind: 'ai', ai_source: source });
  });

  it('a search engine is search, and Gemini is not mistaken for Google search', () => {
    for (const host of ['www.google.com', 'google.co.il', 'www.bing.com', 'duckduckgo.com', 'search.brave.com']) expect(from(host)).toEqual({ ref_kind: 'search' });
    expect(from('gemini.google.com').ref_kind).toBe('ai');
    expect(from('', 'google')).toEqual({ ref_kind: 'search' });
  });

  it('social, the site itself, direct and other', () => {
    expect(from('l.facebook.com')).toEqual({ ref_kind: 'social' });
    expect(from('t.co')).toEqual({ ref_kind: 'social' });
    expect(from('wa.me')).toEqual({ ref_kind: 'social' });
    expect(from('site.example')).toEqual({ ref_kind: 'site' });
    expect(from('app.site.example')).toEqual({ ref_kind: 'site' });
    expect(from('', 'site')).toEqual({ ref_kind: 'site' });
    expect(from('', 'mutaba3a-landing')).toEqual({ ref_kind: 'site' });
    expect(from('')).toEqual({ ref_kind: 'direct' });
    expect(from('some-blog.example')).toEqual({ ref_kind: 'other' });
    expect(from('', 'newsletter-x')).toEqual({ ref_kind: 'other' });
  });

  it('answers only the two enums: never a host, a path or a query', () => {
    const out = JSON.stringify(from('chatgpt.com', 'chatgpt.com?secret=1'));
    expect(out).toBe('{"ref_kind":"ai","ai_source":"chatgpt"}');
    expect(Object.keys(from('some-blog.example', 'x'))).toEqual(['ref_kind']);
  });

  it('referralFromBrowser reads the referrer host and utm_source only', () => {
    expect(referralFromBrowser({ referrer: 'https://www.perplexity.ai/search?q=vat+calculator' }, { hostname: 'site.example', search: '' })).toEqual({ ref_kind: 'ai', ai_source: 'perplexity' });
    expect(referralFromBrowser({ referrer: '' }, { hostname: 'site.example', search: '?utm_source=chatgpt.com' })).toEqual({ ref_kind: 'ai', ai_source: 'chatgpt' });
    expect(referralFromBrowser({ referrer: 'not a url' }, { hostname: 'site.example', search: '' })).toEqual({ ref_kind: 'direct' });
  });
});
