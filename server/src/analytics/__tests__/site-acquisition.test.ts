import { describe, expect, it } from 'vitest';
import { sanitizeSiteAcquisition, siteSignupEventProperties, siteSignupsPulseLine, summarizeSiteSignups, type SiteSignupFact } from '../site-acquisition.js';

describe('MUT-2266 sanitizeSiteAcquisition', () => {
  it('keeps a full, valid acquisition as is', () => {
    const full = { from: 'tool', tool: 'due_date', lang: 'en', ref_kind: 'ai', ai_source: 'perplexity', utm_campaign: 'mutaba3a-site-tool' };
    expect(sanitizeSiteAcquisition(full)).toEqual(full);
  });

  it.each([
    ['no object', 'from=tool'],
    ['null', null],
    ['an array', ['tool']],
    ['a missing page', { lang: 'ar', ref_kind: 'direct' }],
    ['an unknown page', { from: '/tools/vat', lang: 'ar', ref_kind: 'direct' }],
    ['an unknown language', { from: 'home', lang: 'fr', ref_kind: 'direct' }],
    ['an unknown source', { from: 'home', lang: 'ar', ref_kind: 'https://chatgpt.com/c/123' }],
    ['a number', { from: 1, lang: 'ar', ref_kind: 'direct' }],
  ])('%s is no acquisition', (_label, raw) => {
    expect(sanitizeSiteAcquisition(raw)).toBeNull();
  });

  it('drops optional values that are unknown or do not belong, and every other key', () => {
    expect(sanitizeSiteAcquisition({ from: 'feature', tool: 'vat', lang: 'ar', ref_kind: 'search', ai_source: 'claude', utm_campaign: 'someone@example.com', referrer: 'https://google.com/?q=x', ip: '1.2.3.4' })).toEqual({
      from: 'feature',
      lang: 'ar',
      ref_kind: 'search',
    });
    expect(sanitizeSiteAcquisition({ from: 'tool', tool: 'mortgage', lang: 'ar', ref_kind: 'ai', ai_source: 'bard' })).toEqual({ from: 'tool', lang: 'ar', ref_kind: 'ai' });
  });

  it('the event carries the stored enums and nothing else', () => {
    const acquisition = sanitizeSiteAcquisition({ from: 'answer', lang: 'he', ref_kind: 'direct' })!;
    expect(siteSignupEventProperties(acquisition)).toEqual({ from: 'answer', lang: 'he', ref_kind: 'direct' });
    expect(siteSignupEventProperties({ ...acquisition, utm_campaign: 'mutaba3a-site-blog' })).toEqual({ from: 'answer', lang: 'he', ref_kind: 'direct', utm_campaign: 'mutaba3a_site_blog' });
  });
});

describe('MUT-2268 summary and pulse line', () => {
  const fact = (acquisition: SiteSignupFact['acquisition'], documented = false, paying = false): SiteSignupFact => ({ acquisition, documented, paying });

  it('counts per dimension, most first, and per page (kind + tool + language)', () => {
    const summary = summarizeSiteSignups(
      [
        fact({ from: 'tool', tool: 'vat', lang: 'ar', ref_kind: 'ai', ai_source: 'chatgpt' }, true, true),
        fact({ from: 'tool', tool: 'vat', lang: 'ar', ref_kind: 'search' }, true),
        fact({ from: 'home', lang: 'he', ref_kind: 'direct' }),
      ],
      '2026-12-14',
    );
    expect(summary).toMatchObject({ since: '2026-12-14', signups: 3, documented: 2, paying: 1 });
    expect(summary.pages).toEqual([
      { value: 'tool vat ar', signups: 2, documented: 2, paying: 1 },
      { value: 'home he', signups: 1, documented: 0, paying: 0 },
    ]);
    expect(summary.by.tool).toEqual([{ value: 'vat', signups: 2, documented: 2, paying: 1 }]);
    expect(summary.by.ai_source).toEqual([{ value: 'chatgpt', signups: 1, documented: 1, paying: 1 }]);
    expect(summary.by.ref_kind.map((b) => b.value)).toEqual(['ai', 'direct', 'search']);
    expect(siteSignupsPulseLine(summary)).toBe('Site sign-ups this week: 3 (top: tool vat ar 2, chatgpt 1; first document 2, paying 1)');
  });

  it('an empty week says 0, and no assistant leaves it out of the top', () => {
    expect(siteSignupsPulseLine(summarizeSiteSignups([], '2026-12-14'))).toBe('Site sign-ups this week: 0');
    expect(siteSignupsPulseLine(summarizeSiteSignups([fact({ from: 'help', lang: 'ar', ref_kind: 'search' })], '2026-12-14'))).toBe(
      'Site sign-ups this week: 1 (top: help ar 1; first document 0, paying 0)',
    );
  });
});
