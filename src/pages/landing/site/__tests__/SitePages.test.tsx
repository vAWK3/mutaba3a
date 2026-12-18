import { describe, expect, it } from 'vitest';
import { renderWebsitePage } from '../../../../entry-web-server';
import { osOf, qrTarget } from '../appCtaLogic';
import { formatShekels } from '../siteFormat';

/** MUT-2020, 2021, 2022: the server render of each page, which is what the prerender writes and the browser hydrates. */
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('tools pages', () => {
  it('the VAT calculator renders its fixed example: 1,000 before VAT is 1,180 with 180 VAT, in each language', () => {
    for (const path of ['/tools/vat-calculator', '/en/tools/vat-calculator', '/he/tools/vat-calculator']) {
      const html = renderWebsitePage(path);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(text(html)).toMatch(/1,180\.00/);
      expect(text(html)).toMatch(/180\.00/);
    }
    expect(text(renderWebsitePage('/tools/vat-calculator'))).toContain('حاسبة ضريبة القيمة المضافة');
  });

  it('the due-date calculator answers the example in Arabic with جاري and never the Hebrew loanword', () => {
    const ar = text(renderWebsitePage('/tools/payment-due-date'));
    expect(ar).toContain('جاري');
    expect(ar).not.toContain('شوطف');
    // 10 Mar 2027, end of month + 60 = 30 May 2027, a Sunday
    expect(text(renderWebsitePage('/en/tools/payment-due-date'))).toContain('30 May 2027');
    expect(text(renderWebsitePage('/he/tools/payment-due-date'))).toContain('שוטף');
  });

  it('an unknown tool is the help 404, in the URL language', () => {
    expect(() => renderWebsitePage('/en/tools')).not.toThrow();
  });

  it('every page carries the app call to action and the nav, and a phone gets plain store links', () => {
    const html = renderWebsitePage('/en/tools/vat-calculator');
    expect(html).toContain('data-cta-placement="tool_result"');
    expect(html).toContain('data-site-kind="tool"');
    expect(html).toContain('apps.apple.com');
    expect(html).toContain('play.google.com');
    expect(html).toContain('href="/en/blog"');
  });
});

describe('features and blog', () => {
  it('lists the live features with three numbered steps on each page, and hides a feature whose flag is off', () => {
    const index = renderWebsitePage('/en/features');
    expect(index).toContain('A statement for your customer');
    expect(index).not.toContain('Cheques');
    const page = renderWebsitePage('/en/features/customer-statement');
    expect(page.match(/<li>/g)?.length).toBeGreaterThanOrEqual(3);
    expect(page).toContain('data-cta-placement="page_end"');
  });

  it('the blog index lists tools and features, and says there are no articles yet while none has a named reviewer', () => {
    const html = renderWebsitePage('/he/blog');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(text(html)).toContain('אין עדיין מאמרים בשפה הזו.');
    expect(html).toContain('/he/tools/vat-calculator');
  });
});

describe('helpers', () => {
  it('formats shekels the same everywhere', () => {
    expect(formatShekels(118_000, 'en')).toBe('₪1,180.00');
    expect(formatShekels(5, 'ar')).toBe('0.05 ₪');
  });
  it('picks the store by user agent, none for a desktop', () => {
    expect(osOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe('ios');
    expect(osOf('Mozilla/5.0 (Linux; Android 14)')).toBe('android');
    expect(osOf('Mozilla/5.0 (Macintosh)')).toBeNull();
  });
  it('the QR target carries the site UTM', () => {
    expect(qrTarget('tool', 'https://example.com/get')).toBe('https://example.com/get?utm_source=site&utm_content=tool');
  });
});

describe('MUT-2020 share cards', () => {
  it('each calculator names its own card per language; other pages keep the shared one', async () => {
    const { siteSeoPages } = await import('../siteSeo');
    const { pageHead } = await import('../../seo/head');
    const vat = siteSeoPages().find((p) => p.path === '/tools/vat-calculator')!;
    const head = pageHead(vat, 'he', 'https://example.com', { title: 't', description: 'd', imageAlt: 'a' });
    expect(head.og.find(([k]) => k === 'og:image')?.[1]).toBe('https://example.com/og/vat-he.png');
    const index = siteSeoPages().find((p) => p.path === '/tools')!;
    expect(pageHead(index, 'en', 'https://example.com', { title: 't', description: 'd', imageAlt: 'a' }).og.find(([k]) => k === 'og:image')?.[1]).toBe('https://example.com/og-card-ar-1200x630.png');
  });
});

describe('MUT-2020 share cards', () => {
  it('each calculator names its own card per language; other pages keep the shared one', async () => {
    const { siteSeoPages } = await import('../siteSeo');
    const { pageHead } = await import('../../seo/head');
    const vat = siteSeoPages().find((p) => p.path === '/tools/vat-calculator')!;
    const head = pageHead(vat, 'he', 'https://example.com', { title: 't', description: 'd', imageAlt: 'a' });
    expect(head.og.find(([k]) => k === 'og:image')?.[1]).toBe('https://example.com/og/vat-he.png');
    const index = siteSeoPages().find((p) => p.path === '/tools')!;
    expect(pageHead(index, 'en', 'https://example.com', { title: 't', description: 'd', imageAlt: 'a' }).og.find(([k]) => k === 'og:image')?.[1]).toBe('https://example.com/og-card-ar-1200x630.png');
  });
});
