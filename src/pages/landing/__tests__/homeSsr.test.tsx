import { describe, expect, it } from 'vitest';
import { renderWebsitePage } from '../../../entry-web-server';
import { ANSWERS } from '../../../content/answers';
import { gateOf, homeAnswers } from '../../../content/answers/homeGates';
import { localizedPath } from '../seo/languages';
import { sitePages } from '../seo/pages';

/** MUT-2260: the home as the prerender writes it (no JavaScript): one heading, the calculator's worked example, the ungated answers. */
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('home prerender', () => {
  it.each([['/', 'ar'], ['/en/', 'en'], ['/he/', 'he']] as const)('%s: one h1, the VAT example and the tools band', (path) => {
    const html = renderWebsitePage(path);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain('data-part="home-calculator"');
    expect(html).toContain('data-part="tools"');
    expect(html).toContain('data-part="answers"');
    expect(html).toContain('data-cta-placement="home"');
  });

  it('shows every ungated answer, and none that speaks of invoicing or prices, which is also what its FAQPage carries', () => {
    const page = sitePages({ termsVersions: [], answers: ANSWERS }).find((p) => p.path === '/')!;
    const shown = homeAnswers(ANSWERS.built, { starter: false, prices: false });
    expect(shown.length).toBeGreaterThan(0);
    for (const language of ['ar', 'en', 'he'] as const) {
      const html = plain(renderWebsitePage(localizedPath('/', language)));
      const faq = page.structured?.[language]?.faq ?? [];
      expect(faq.map((entry) => entry.q)).toEqual(shown.map((answer) => answer.text[language].q));
      for (const entry of faq) expect(html).toContain(entry.q);
    }
    // MUT-2262: the Hebrew home reads in its own language; its legal pages do not exist
    expect(plain(renderWebsitePage('/he/'))).toMatch(/[\u0590-\u05FF]/);
    for (const answer of ANSWERS.built.filter((each) => gateOf(each) !== null)) {
      expect(plain(renderWebsitePage('/en/'))).not.toContain(answer.text.en.q);
    }
  });
});
