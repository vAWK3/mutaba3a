import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderWebsitePage } from '../../../entry-web-server';
import { jsonLdFor } from '../../../pages/landing/seo/jsonLd';
import { sitePages } from '../../../pages/landing/seo/pages';
import { llmsFullTxt, llmsTxt, sitemapXml } from '../../../pages/landing/seo/seoFiles';
import { siteSeoPages } from '../../../pages/landing/site/siteSeo';
import { addMonths, isBuilt, parseAnswer, wordCount, type Answer } from '../answerSchema';
import { answersCatalog, answersForPath } from '../catalog';

/** MUT-2254 (ADR-660): the answers bank, its gate, and that every surface says what the page shows. */
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..') + '/';
const FILES = readdirSync(DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ name, json: JSON.parse(readFileSync(`${DIR}${name}`, 'utf8')) as unknown }));
const ORIGIN = 'https://example.test';
const TODAY = '2026-12-18';
const BANK = answersCatalog({ files: FILES, today: TODAY });
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const label = { ar: 'سلطة الضرائب', en: 'Tax Authority', he: 'רשות המסים' };
const body = (extra: Record<string, unknown> = {}) => ({
  kind: 'tax',
  status: 'reviewed',
  ar: { q: 'س', a: Array(35).fill('كلمة').join(' ') },
  en: { q: 'Q', a: Array(45).fill('word').join(' ') },
  he: { q: 'ש', a: Array(35).fill('מילה').join(' ') },
  sources: [{ url: 'https://www.gov.il/he/departments/israel_tax_authority', label }],
  reviewer: { name: 'A. Accountant', role: label },
  lastReviewed: '2026-12-01',
  linksTo: { section: 'tools', slug: 'vat-calculator' },
  ...extra,
});
const parsed = (extra?: Record<string, unknown>) => {
  const result = parseAnswer('x', body(extra));
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.answer;
};

describe('the bank', () => {
  it('every file passes the schema', () => {
    expect(BANK.problems).toEqual([]);
    expect(BANK.all).toHaveLength(16);
  });

  it('holds the 16 questions: product answers reviewed, tax answers published with no reviewer yet, the place answer a draft', () => {
    expect(BANK.built).toHaveLength(15);
    expect(BANK.built.filter((a) => a.kind === 'tax').every((a) => a.status === 'published' && a.reviewer === null)).toBe(true);
    expect(BANK.all.filter((a) => a.kind === 'place').every((a) => a.status === 'draft')).toBe(true);
  });

  it('every direct answer has the words the schema wants, in all three languages', () => {
    for (const answer of BANK.all) for (const l of ['ar', 'en', 'he'] as const) expect(wordCount(answer.text[l].a)).toBeGreaterThanOrEqual(l === 'en' ? 40 : 30);
  });

  it('never writes the Hebrew loanword in Arabic or says Israel in Arabic or English', () => {
    for (const answer of BANK.all) {
      expect(JSON.stringify(answer.text.ar)).not.toContain('شوطف');
      expect(JSON.stringify([answer.text.ar, answer.text.en])).not.toMatch(/إسرائيل|Israel/);
    }
  });

  it('every answer is shown on a page the registry has', () => {
    const paths = new Set(sitePages({ termsVersions: [], site: siteSeoPages({ answers: BANK }) }).map((p) => p.path));
    for (const answer of BANK.all) expect(paths.has(`/${answer.linksTo.section}${answer.linksTo.slug ? `/${answer.linksTo.slug}` : ''}`)).toBe(true);
  });

  it('no tax answer is within 30 days of its 12 months running out', () => {
    for (const answer of BANK.built.filter((a) => a.kind !== 'product')) expect(addMonths(answer.lastReviewed!, 12) > addMonths(TODAY, 1)).toBe(true);
  });
});

describe('the gate (isBuilt)', () => {
  it('a draft tax answer is not built, reviewed or not a product', () => {
    expect(isBuilt(parsed({ status: 'draft' }), TODAY)).toBe(false);
  });
  it('a published tax answer (reviewer pending) is built with its date and source, and only a tax answer may be published', () => {
    expect(isBuilt(parsed({ status: 'published', reviewer: null }), TODAY)).toBe(true);
    expect(isBuilt(parsed({ status: 'published', reviewer: null, lastReviewed: '2025-12-17' }), TODAY)).toBe(false);
    expect(parseAnswer('x', body({ status: 'published', reviewer: null, lastReviewed: null })).ok).toBe(false);
    expect(parseAnswer('x', body({ status: 'published' })).ok).toBe(false);
    expect(parseAnswer('x', body({ status: 'published', reviewer: null, kind: 'place', places: ['sakhnin'] })).ok).toBe(false);
  });
  it('a reviewed tax answer is built; 12 months after its review it drops out', () => {
    expect(isBuilt(parsed(), TODAY)).toBe(true);
    expect(isBuilt(parsed({ lastReviewed: '2025-12-18' }), TODAY)).toBe(true);
    expect(isBuilt(parsed({ lastReviewed: '2025-12-17' }), TODAY)).toBe(false);
  });
  it('a reviewed tax answer without its reviewer, date or source does not parse, so it cannot be built', () => {
    expect(parseAnswer('x', body({ reviewer: null })).ok).toBe(false);
    expect(parseAnswer('x', body({ lastReviewed: null })).ok).toBe(false);
    expect(parseAnswer('x', body({ sources: [] })).ok).toBe(false);
    expect(parseAnswer('x', body({ sources: [{ url: 'https://example.com/blog', label }] })).ok).toBe(false);
  });
  it('rejects an answer outside 30/40 to 60 words, a missing language and an unknown key', () => {
    expect(parseAnswer('x', body({ en: { q: 'Q', a: 'too short' } })).ok).toBe(false);
    expect(parseAnswer('x', body({ en: { q: 'Q', a: Array(61).fill('w').join(' ') } })).ok).toBe(false);
    expect(parseAnswer('x', body({ he: undefined })).ok).toBe(false);
    expect(parseAnswer('x', body({ extra: 1 })).ok).toBe(false);
    expect(parseAnswer('x', body({ ar: { q: 'س', a: `شوطف ${Array(34).fill('كلمة').join(' ')}` } })).ok).toBe(false);
  });
  it('addMonths clamps the day', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-18', 12)).toBe('2027-12-18');
  });
});

describe('what the surfaces say', () => {
  const pages = sitePages({ termsVersions: [], site: siteSeoPages({ answers: BANK }) });
  const draft = BANK.all.find((a) => a.id === 'which-tax-office') as Answer;

  it('the FAQPage of a page is its visible answers, word for word, in each language', () => {
    for (const language of ['ar', 'en', 'he'] as const) {
      const path = language === 'ar' ? '/features' : `/${language}/features`;
      const html = text(renderWebsitePage(path));
      const page = pages.find((p) => p.path === '/features')!;
      const blocks = jsonLdFor(page.structured?.[language], { origin: ORIGIN, language, path: '/features', email: 'x@y.z' });
      const faq = blocks.find((b) => (b as { '@type': string })['@type'] === 'FAQPage') as { mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }> };
      expect(faq.mainEntity).toHaveLength(answersForPath(BANK, '/features').length);
      for (const entry of faq.mainEntity) {
        expect(html).toContain(entry.name);
        expect(html).toContain(entry.acceptedAnswer.text);
      }
    }
  });

  it('a draft answer is on no page, in no FAQPage, not in llms-full.txt and moves no sitemap lastmod', () => {
    for (const path of ['/tools/vat-calculator', '/en/tools/vat-calculator', '/he/tools/vat-calculator', '/features', '/en/features/issue-documents']) {
      const html = text(renderWebsitePage(path));
      for (const l of ['ar', 'en', 'he'] as const) expect(html).not.toContain(draft.text[l].a);
    }
    expect(JSON.stringify(pages.map((p) => p.structured))).not.toContain(draft.text.en.q);
    expect(llmsFullTxt(pages, BANK, ORIGIN)).not.toContain(draft.text.en.q);
    expect(draft.lastReviewed).toBeNull();
  });

  it('a published tax answer (reviewer pending) shows its date as Last updated, a reviewed one as Last reviewed', () => {
    expect(text(renderWebsitePage('/tools/vat-calculator'))).toContain('آخر تحديث 19 كانون الأول 2026');
    expect(text(renderWebsitePage('/features'))).toContain('آخر مراجعة 18 كانون الأول 2026');
  });

  it('a block shows the question as a heading, the answer, and its date, readable without JavaScript', () => {
    const html = renderWebsitePage('/features');
    expect(html).toContain('id="answer-what-is-mtb3a"');
    expect(html).toContain('<h3>ما هي متابعة؟</h3>');
    expect(text(html)).toContain('آخر مراجعة 18 كانون الأول 2026');
    expect(html).not.toContain('<script');
  });

  it('a page carries its answers: the due-date tool shows جاري+60, the features index the product answers', () => {
    expect(text(renderWebsitePage('/tools/payment-due-date'))).toContain('جاري+60 يعني');
    expect(text(renderWebsitePage('/en/features'))).toContain('What is MTB3A?');
  });

  it('llms-full.txt: every built answer per language with its canonical URL and review date; llms.txt links it', () => {
    const full = llmsFullTxt(pages, BANK, ORIGIN);
    expect(full).toContain('# MTB3A answers: Arabic (ar)');
    expect(full).toContain('## What does end of month + 60 mean, and how is the date counted?');
    expect(full).toContain('URL: https://example.test/en/tools/payment-due-date#answer-end-of-month-plus-60');
    expect(full).toContain('Last reviewed: 2026-12-18');
    expect((full.match(/^## /gm) ?? []).length).toBe(BANK.built.length * 3);
    expect(llmsTxt(pages, ORIGIN, { answers: true })).toContain('(https://example.test/llms-full.txt)');
    expect(llmsTxt(pages, ORIGIN)).not.toContain('llms-full.txt');
  });

  it('llms-full.txt refuses an answer shown on no page', () => {
    const lost = answersCatalog({ files: [{ name: 'lost.json', json: { ...(FILES[0]!.json as object), linksTo: { section: 'tools', slug: 'nothing' } } }], today: TODAY });
    expect(() => llmsFullTxt(pages, lost, ORIGIN)).toThrow(/not a website page/);
  });

  it('the sitemap lastmod of a page is the newest review of its answers', () => {
    const xml = sitemapXml(pages, ORIGIN);
    expect(xml).toContain('<lastmod>2026-12-18</lastmod>');
    expect(pages.find((p) => p.path === '/privacy')?.lastmod).toBeUndefined();
  });
});
