import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { publishedPages, renderHelpPagesModule, stepsOf, type RawPage } from '../../scripts/help-pages.js';
import { HELP_INDEX, buildHelpIndex, searchHelp, type HelpEntry } from '../index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const t = (ar: string, en: string, he?: string) => ({ ar, en, ...(he ? { he } : {}) });

const FIXTURE: HelpEntry[] = [
  { id: 'forward-receipts', kind: 'page', title: t('كيف أُعيد توجيه الإيصالات بالبريد؟', 'How do I forward receipts by email?', 'איך מעבירים קבלות במייל?'), lead: t('أعِد توجيه الرسالة', 'Forward the email to the receipts address'), steps: [t('افتح الرسالة', 'Open the email', 'פותחים את המייל'), t('أعِد توجيهها', 'Forward it')], publicSlug: 'forward-receipts', route: null, languages: ['ar', 'en', 'he'] },
  { id: 'accountant', kind: 'guide', title: t('دعوة المحاسب', 'Invite your accountant'), lead: t('يقرأ ملفك', 'Your accountant reads your profile'), steps: [t('افتح المشاركة', 'Open sharing')], publicSlug: null, route: '/p/x/settings', languages: ['ar', 'en'] },
];

describe('searchHelp (MUT-1157)', () => {
  it('finds the page in the asked language, with its steps', () => {
    const [hit] = searchHelp(FIXTURE, 'كيف أعيد توجيه الإيصالات بالبريد', 'ar');
    expect(hit).toMatchObject({ id: 'forward-receipts', locale: 'ar', steps: ['افتح الرسالة', 'أعِد توجيهها'] });
  });

  it('finds the same page for an Arabic question with and without tashkeel', () => {
    const plain = searchHelp(FIXTURE, 'اعيد توجيه الايصالات', 'ar').map((h) => h.id);
    const marked = searchHelp(FIXTURE, 'أَعِدْ تَوْجِيهَ الإِيصَالاتِ', 'ar').map((h) => h.id);
    expect(plain).toEqual(['forward-receipts']);
    expect(marked).toEqual(plain);
  });

  it('falls back to English, whole answer, when the entry lacks the locale', () => {
    const [hit] = searchHelp(FIXTURE, 'invite your accountant', 'he');
    expect(hit).toMatchObject({ id: 'accountant', locale: 'en', title: 'Invite your accountant', steps: ['Open sharing'] });
    const [he] = searchHelp(FIXTURE, 'מעבירים קבלות במייל', 'he');
    expect(he).toMatchObject({ id: 'forward-receipts', locale: 'he', steps: ['פותחים את המייל', 'Forward it'] });
  });

  it('answers an unknown question with an empty list, not an error', () => {
    expect(searchHelp(FIXTURE, 'what is the weather in Amman', 'en')).toEqual([]);
    expect(searchHelp(FIXTURE, '   ', 'en')).toEqual([]);
  });

  it('carries the in-app route only where the entry has one', () => {
    expect(searchHelp(FIXTURE, 'invite your accountant', 'en')[0]).toMatchObject({ route: '/p/x/settings', publicSlug: null });
    expect(searchHelp(FIXTURE, 'forward receipts by email', 'en')[0]).toMatchObject({ route: null, publicSlug: 'forward-receipts' });
  });
});

describe('the built index (MUT-1157)', () => {
  it('holds the guides, and a website guide has a public slug', () => {
    expect(HELP_INDEX.length).toBeGreaterThan(0);
    expect(searchHelp(HELP_INDEX, 'how do I invite my accountant', 'en')[0]).toMatchObject({ id: 'accountant-access', publicSlug: 'accountant-access' });
  });

  it('a page and a guide with one slug: the page wins', () => {
    const index = buildHelpIndex([{ slug: 'x', languages: ['ar', 'en'], title: t('a', 'Page'), lead: t('a', 'p'), steps: [] }], [{ id: 'x', title: t('b', 'Guide'), lead: t('b', 'g'), steps: [] }]);
    expect(index.map((e) => e.kind)).toEqual(['page']);
  });
});

describe('published pages only (MUT-1157 AC1)', () => {
  const page = (slug: string, status: string): RawPage => ({ slug, status, languages: ['ar', 'en'], title: t('ا', slug), lead: t('ا', slug), blocks: [{ kind: 'list', items: [t('خطوة', 'step')] }] });

  it('a draft never reaches the server, even when it would match best', () => {
    const kept = publishedPages([page('draft-page', 'draft'), page('live-page', 'published')]);
    expect(kept.map((p) => p.slug)).toEqual(['live-page']);
  });

  it('flattens list items, else a Q and A page’s answers, else the paragraphs', () => {
    expect(stepsOf({ ...page('a', 'published'), blocks: [{ kind: 'p', text: t('نص', 'text') }], qa: [{ q: t('س', 'q'), a: t('ج', 'a') }] })).toEqual([t('ج', 'a')]);
    expect(stepsOf({ ...page('a', 'published'), blocks: [{ kind: 'p', text: t('نص', 'text') }] })).toEqual([t('نص', 'text')]);
  });

  it('the generated copy is up to date (else: npm --prefix server run help:sync)', () => {
    expect(readFileSync(resolve(HERE, '../help-pages.generated.ts'), 'utf8')).toBe(renderHelpPagesModule());
  });
});
