// MUT-692: the help centre's content format, catalog, registry entries, head, 404s and import guard.
// Dependency-free: `npm run seo:test` (node --test, Node 22.18+ strips the TypeScript of the pure modules).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHelpPage } from '../../../src/content/help/helpPageSchema.ts';
import { helpCatalog, lastReviewedOf } from '../../../src/content/help/catalog.ts';
import { helpSeoPages } from '../../../src/pages/landing/help/helpSeo.ts';
import { HELP_COPY, formatHelpDate } from '../../../src/pages/landing/help/copy.ts';
import { sitePages, templateOf } from '../../../src/pages/landing/seo/pages.ts';
import { headTags, pageHead } from '../../../src/pages/landing/seo/head.ts';
import { notFoundFile, notFoundHtml, sitemapXml } from '../../../src/pages/landing/seo/seoFiles.ts';
import { loadDictionary, prerenderPlan, readHelpCatalog } from '../lib.mjs';
import { resolveStatic } from '../serve-dist.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CONTENT = join(ROOT, 'src/content/help');
const ORIGIN = 'https://example.test';
const SOURCE = 'https://www.gov.il/he/departments/israel_tax_authority';

const text = (base, he = true) => ({ ar: `${base} بالعربية`, en: `${base} in English`, ...(he ? { he: `${base} בעברית` } : {}) });

/** A valid page; `over` replaces top-level fields. */
function page(over = {}) {
  const he = (over.languages ?? ['ar', 'en', 'he']).includes('he');
  return {
    slug: 'sample-page',
    type: 'explainer',
    cluster: 'allocation',
    status: 'published',
    languages: ['ar', 'en', 'he'],
    title: text('Title', he),
    description: text('Description', he),
    lead: text('Lead', he),
    blocks: [{ kind: 'p', text: text('Body', he) }],
    sources: [{ url: SOURCE, label: text('Source', he), authority: 'tax-authority' }],
    citesRule: true,
    related: [],
    ...over,
  };
}

const problems = (raw, slug = 'sample-page') => {
  const result = parseHelpPage(raw, slug);
  return result.ok ? [] : result.problems;
};

test('schema: a complete page parses', () => {
  assert.deepEqual(problems(page()), []);
  assert.deepEqual(problems(page({ languages: ['ar', 'en'], title: text('T', false), description: text('D', false), lead: text('L', false), blocks: [], sources: [], citesRule: false })), []);
});

test('schema: Hebrew exactly when the page lists it (T2)', () => {
  assert.match(problems({ ...page(), languages: ['ar', 'en'] }).join('\n'), /has he, but the page's languages don't list he/);
  assert.match(problems(page({ title: text('T', false) })).join('\n'), /title: needs a non-empty he line/);
  assert.match(problems(page({ languages: ['en', 'ar', 'he'] })).join('\n'), /starts with "ar", "en"/);
  assert.match(problems(page({ languages: ['ar', 'en', 'fr'] })).join('\n'), /"fr" is not ar, en or he/);
});

test('schema: no price, currency or plan outside a dated rule; no "Israel" in ar or en (AC4, Basel)', () => {
  const p = (over) => problems(page({ blocks: [{ kind: 'p', text: { ...text('Body'), ...over } }] })).join('\n');
  assert.match(p({ en: 'It costs 5,000 ₪' }), /amount or currency belongs in a dated rule/);
  assert.match(p({ he: 'מעל 5,000 ש"ח' }), /amount or currency/);
  assert.match(p({ ar: 'بقيمة 5000 شيكل' }), /amount or currency/);
  assert.match(p({ en: 'On the Starter plan' }), /names a plan/);
  assert.match(p({ en: 'Start your free trial' }), /names a plan/);
  assert.match(p({ ar: 'اختر الباقة' }), /names a plan/);
  assert.match(p({ en: 'Israel Tax Authority' }), /says "Israel"/);
  assert.match(p({ ar: 'سلطة الضرائب في إسرائيل' }), /says "Israel"/);
  assert.equal(p({ he: 'המודל של רשות המסים נקרא «חשבוניות ישראל»' }), '', 'Hebrew may use the authority\'s own names');
});

test('schema: a dated rule carries an amount, a date and one of the page\'s sources, on a page that cites a rule', () => {
  const rule = { kind: 'dated-rule', text: text('From 5,000 ₪ before VAT'), asOf: '2026-06-01', source: SOURCE };
  assert.deepEqual(problems(page({ blocks: [rule] })), []);
  assert.match(problems(page({ blocks: [rule], citesRule: false })).join('\n'), /dated rule needs "citesRule": true/);
  assert.match(problems(page({ blocks: [{ ...rule, asOf: '2026-02-30' }] })).join('\n'), /asOf: needs a date/);
  assert.match(problems(page({ blocks: [{ ...rule, source: 'https://www.gov.il/other' }] })).join('\n'), /must be one of the page's sources/);
});

test('schema: sources are https on gov.il; a page that cites a rule links the Tax Authority', () => {
  const source = (url, authority = 'tax-authority') => ({ url, label: text('S'), authority });
  assert.match(problems(page({ sources: [source('http://www.gov.il/x')] })).join('\n'), /https link on gov.il/);
  assert.match(problems(page({ sources: [source('https://example.com/x')] })).join('\n'), /https link on gov.il/);
  assert.match(problems(page({ sources: [source('https://www.gov.il/x', 'other')] })).join('\n'), /links the Tax Authority's own page/);
  assert.deepEqual(problems(page({ sources: [source('https://taxes.gov.il/x')] })), []);
});

test('schema: Q and A pages have questions, explainers don\'t; unknown keys and bad slugs are named', () => {
  const qa = [{ q: text('Q'), a: text('A') }];
  assert.deepEqual(problems(page({ type: 'qa', qa })), []);
  assert.match(problems(page({ type: 'qa' })).join('\n'), /needs at least one question/);
  assert.match(problems(page({ qa })).join('\n'), /only a Q and A page has questions/);
  assert.match(problems(page({ price: 1 })).join('\n'), /"price" is not part of the format/);
  assert.match(problems(page(), 'other-name').join('\n'), /must equal the file name/);
  assert.match(problems(page({ slug: 'Bad_Slug' }), 'Bad_Slug').join('\n'), /not a lower-case ASCII slug/);
  assert.match(problems(page({ related: ['sample-page'] })).join('\n'), /does not list itself/);
  assert.match(problems(page({ title: { ar: ' ', en: 'x', he: 'y' } })).join('\n'), /non-empty ar line/);
});

test('content: every page file in src/content/help/pages parses, and a published page that cites a rule has a review', () => {
  const catalog = readHelpCatalog(CONTENT, { VITE_HELP_DRAFTS: '1' });
  assert.deepEqual(catalog.problems, {});
  const reviews = JSON.parse(readFileSync(join(CONTENT, 'reviews.json'), 'utf8'));
  for (const each of catalog.pages) {
    if (each.status === 'published' && each.citesRule) assert.ok(lastReviewedOf(each, reviews), `${each.slug} cites a rule and has no review (MUT-698)`);
  }
  for (const review of reviews) assert.ok(catalog.page(review.page), `reviews.json names an unknown page "${review.page}"`);
});

const FILES = [
  { name: 'b-explainer.json', json: page({ slug: 'b-explainer', related: ['a-qa', 'c-receipts', 'missing'] }) },
  { name: 'a-qa.json', json: page({ slug: 'a-qa', type: 'qa', qa: [{ q: text('Q'), a: text('A') }] }) },
  {
    name: 'c-receipts.json',
    json: page({
      slug: 'c-receipts',
      cluster: 'receipts',
      languages: ['ar', 'en'],
      title: text('T', false),
      description: text('D', false),
      lead: text('L', false),
      blocks: [],
      sources: [],
      citesRule: false,
    }),
  },
  { name: 'd-draft.json', json: page({ slug: 'd-draft', status: 'draft' }) },
  { name: 'e-broken.json', json: { slug: 'e-broken' } },
];

test('catalog: published pages only (drafts in the QA build), in index order, by topic and language', () => {
  const catalog = helpCatalog({ files: FILES, reviews: [] });
  assert.deepEqual(catalog.pages.map((p) => p.slug), ['b-explainer', 'c-receipts', 'a-qa'], 'explainers first, then questions');
  assert.ok(catalog.problems['e-broken.json']?.length > 0, 'a broken file is reported, not shown');
  assert.deepEqual(catalog.languages, ['ar', 'en', 'he']);
  assert.deepEqual(catalog.topics('ar').map((t) => t.cluster), ['allocation', 'receipts']);
  assert.deepEqual(catalog.topics('he').map((t) => t.cluster), ['allocation']);
  assert.deepEqual(catalog.topicsWithout('he'), ['receipts']);
  const explainer = catalog.page('b-explainer');
  assert.deepEqual(catalog.related(explainer, 'he').map((p) => p.slug), ['a-qa'], 'related keeps only pages in the language');
  assert.deepEqual(catalog.related(explainer, 'ar').map((p) => p.slug), ['a-qa', 'c-receipts']);
  assert.equal(catalog.page('d-draft'), undefined);
  assert.ok(helpCatalog({ files: FILES, reviews: [], includeDrafts: true }).page('d-draft'));
  assert.deepEqual(helpCatalog({ files: [], reviews: [] }).languages, [], 'no pages: no help centre in any language');
});

test('last reviewed: the oldest of each language\'s latest review, null while any language has none (MUT-698)', () => {
  const p = { slug: 'x', languages: ['ar', 'en', 'he'] };
  const r = (date, languages) => ({ page: 'x', languages, date, reviewer: 'accountant', ticket: 'MUT-1', note: '' });
  assert.equal(lastReviewedOf(p, [r('2026-11-01', ['ar', 'en'])]), null);
  assert.equal(lastReviewedOf(p, [r('2026-11-01', ['ar', 'en', 'he'])]), '2026-11-01');
  assert.equal(lastReviewedOf(p, [r('2026-11-01', ['ar', 'en', 'he']), r('2026-12-01', ['ar', 'en'])]), '2026-11-01');
  assert.equal(lastReviewedOf(p, [r('2026-11-01', ['ar', 'en', 'he']), r('2026-12-01', ['ar', 'en', 'he'])]), '2026-12-01');
  assert.equal(lastReviewedOf(p, [{ ...r('2026-11-01', ['ar', 'en', 'he']), page: 'y' }]), null);
});

test('registry: the index in each help language; each page in its languages; /he/help/<page> noindex without Hebrew', () => {
  const help = helpSeoPages(helpCatalog({ files: FILES, reviews: [] }));
  const pages = sitePages({ termsVersions: [], help });
  const byPath = Object.fromEntries(pages.map((p) => [p.path, p]));
  assert.deepEqual(byPath['/help'].languages, ['ar', 'en', 'he']);
  assert.equal(byPath['/help'].text.he.title, `${HELP_COPY.he.helpCentre} · MTB3A`);
  assert.deepEqual(byPath['/help/c-receipts'].languages, ['ar', 'en']);
  assert.deepEqual(byPath['/help/c-receipts'].noindexLanguages, ['he']);
  assert.deepEqual(byPath['/help/b-explainer'].noindexLanguages, []);
  assert.equal(helpSeoPages(helpCatalog({ files: [], reviews: [] })).length, 0, 'no help pages: no /help either');

  const xml = sitemapXml(pages, ORIGIN);
  assert.match(xml, /<loc>https:\/\/example.test\/he\/help\/b-explainer<\/loc>/);
  assert.ok(!xml.includes('<loc>https://example.test/he/help/c-receipts</loc>'), 'a noindex page is not in the sitemap');
  assert.ok(!xml.includes('hreflang="he" href="https://example.test/he/help/c-receipts"'));
  assert.equal(templateOf('/help'), '/help');
  assert.equal(templateOf('/help/what-is-an-allocation-number'), '/help/:slug');
  assert.equal(templateOf('/help/Bad_Slug'), null);
  assert.equal(templateOf('/help/a/b'), null);
});

test('head: a noindex language says so and lists the page\'s real versions, not itself', () => {
  const help = helpSeoPages(helpCatalog({ files: FILES, reviews: [] }));
  const receipts = help.find((p) => p.path === '/help/c-receipts');
  const head = pageHead(receipts, 'he', ORIGIN, { ...receipts.text.he, imageAlt: 'A' });
  assert.equal(head.noindex, true);
  assert.equal(head.dir, 'rtl');
  assert.deepEqual(head.alternates.map((a) => a.hreflang), ['ar', 'en', 'x-default']);
  assert.ok(headTags(head).includes('<meta name="robots" content="noindex">'));
  const arabic = pageHead(receipts, 'ar', ORIGIN, { ...receipts.text.ar, imageAlt: 'A' });
  assert.ok(!headTags(arabic).some((tag) => tag.includes('noindex')));
});

test('prerender plan: the help pages, their Hebrew and noindex files, with titles from the page files', () => {
  const dir = join(ROOT, 'src/lib/i18n/translations');
  const dictionaries = { ar: loadDictionary(dir, 'ar'), en: loadDictionary(dir, 'en'), he: loadDictionary(dir, 'he') };
  const help = helpSeoPages(helpCatalog({ files: FILES, reviews: [] }));
  const plan = prerenderPlan({ termsVersions: [], origin: ORIGIN, dictionaries, help });
  const files = plan.map((p) => p.file);
  for (const file of ['help.html', 'en/help.html', 'he/help.html', 'help/b-explainer.html', 'he/help/b-explainer.html', 'he/help/c-receipts.html']) {
    assert.ok(files.includes(file), file);
  }
  const hebrew = plan.find((p) => p.urlPath === '/he/help/b-explainer');
  assert.equal(hebrew.head.title, 'Title בעברית · MTB3A');
  assert.equal(hebrew.head.language, 'he');
  assert.equal(plan.find((p) => p.urlPath === '/he/help/c-receipts').head.noindex, true);
  for (const { head } of plan.filter((p) => p.language !== 'he')) assert.ok(!/israel|إسرائيل|₪/i.test(`${head.title} ${head.description}`), head.canonical);
});

test('the real content: nothing ships in production until a page is published; the QA build shows the drafts', () => {
  const production = readHelpCatalog(CONTENT, {});
  assert.ok(production.pages.every((p) => p.status === 'published'));
  const qa = readHelpCatalog(CONTENT, { VITE_HELP_DRAFTS: '1' });
  assert.ok(qa.page('what-is-an-allocation-number'), 'explainer fixture (ar, en, he)');
  assert.equal(qa.page('allocation-number-not-issued')?.type, 'qa', 'Q and A fixture (ar, en, he)');
  assert.deepEqual(qa.page('keep-receipts-for-your-accountant')?.languages, ['ar', 'en'], 'a page without Hebrew');
});

test('dates: Western digits, Levantine months in Arabic (AC10)', () => {
  assert.equal(formatHelpDate('2026-11-15', 'ar'), '15 تشرين الثاني 2026');
  assert.equal(formatHelpDate('2026-01-05', 'ar'), '5 كانون الثاني 2026');
  assert.equal(formatHelpDate('2026-06-01', 'en'), '1 June 2026');
  assert.equal(formatHelpDate('2026-11-15', 'he'), '15 בנובמבר 2026');
  for (let month = 1; month <= 12; month++) {
    const date = formatHelpDate(`2026-${String(month).padStart(2, '0')}-01`, 'ar');
    assert.ok(!/[٠-٩]/.test(date), date);
    assert.ok(!/يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر/.test(date), date);
  }
  assert.throws(() => formatHelpDate('15/11/2026', 'ar'));
});

test('copy: the signup button is Create an account in each language, never a plan; no "Israel" in ar or en (AC9)', () => {
  assert.equal(HELP_COPY.en.signup, 'Create an account');
  assert.equal(HELP_COPY.ar.signup, 'أنشئ حسابًا');
  assert.equal(HELP_COPY.he.signup, 'פתיחת חשבון');
  for (const [language, copy] of Object.entries(HELP_COPY)) {
    const all = JSON.stringify(copy);
    assert.ok(!/Start free|Starter|Freelancer|ابدأ مجانًا|₪/.test(all), language);
    if (language !== 'he') assert.ok(!/Israel|إسرائيل/.test(all), language);
  }
  assert.ok(HELP_COPY.he.notInLanguage && HELP_COPY.he.alsoIn);
});

test('404: one per language prefix, each linking the help centre with the support address (AC8)', () => {
  assert.equal(notFoundFile('ar'), '404.html');
  assert.equal(notFoundFile('en'), 'en/404.html');
  assert.equal(notFoundFile('he'), 'he/404.html');
  const html = notFoundHtml(
    [{ language: 'he', dir: 'rtl', title: HELP_COPY.he.notFound, home: HELP_COPY.he.toHelp, homeHref: '/he/help', contact: 'לפניות: info@mtb3a.com' }],
    'MTB3A',
  );
  assert.match(html, /<html lang="he" dir="rtl">/);
  assert.match(html, /<a href="\/he\/help">למרכז העזרה<\/a>/);
  assert.match(html, /info@mtb3a.com/);
  const en = notFoundHtml([{ language: 'en', dir: 'ltr', title: 'Page not found', home: 'Home page', links: [{ href: '/en/help', label: 'Go to Help' }] }], 'MTB3A');
  assert.match(en, /<a href="\/en\/">Home page<\/a> · <a href="\/en\/help">Go to Help<\/a>/);

  const files = new Set(['/d/404.html', '/d/en/404.html', '/d/he/404.html', '/d/help.html']);
  const isFile = (file) => files.has(file);
  assert.deepEqual(resolveStatic('/d', '/he/help/no-such-page', isFile), { file: '/d/he/404.html', status: 404 });
  assert.deepEqual(resolveStatic('/d', '/en/help/no-such-page', isFile), { file: '/d/en/404.html', status: 404 });
  assert.deepEqual(resolveStatic('/d', '/help/no-such-page', isFile), { file: '/d/404.html', status: 404 });
  assert.deepEqual(resolveStatic('/d', '/help', isFile), { file: '/d/help.html', status: 200 });
});

test('netlify.toml: /en/* and /he/* answer their own 404, unforced (a published file always wins)', () => {
  const rules = readFileSync(join(ROOT, 'netlify.toml'), 'utf8').split('[[redirects]]').slice(1);
  for (const prefix of ['en', 'he']) {
    const rule = rules.find((r) => r.includes(`from = "/${prefix}/*"`));
    assert.ok(rule, prefix);
    assert.match(rule, new RegExp(`to = "/${prefix}/404\\.html"`));
    assert.match(rule, /status = 404/);
    assert.ok(!/force\s*=\s*true/.test(rule));
  }
});

/** Every file under `dir`, recursively. */
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
}

test('bundle: nothing in the help centre imports the portal (T6)', () => {
  const offenders = [];
  for (const dir of ['src/pages/landing/help', 'src/content/help']) {
    for (const file of walk(join(ROOT, dir)).filter((f) => /\.(tsx?|mjs|css)$/.test(f))) {
      const source = readFileSync(file, 'utf8');
      for (const [, specifier] of source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        if (/(^|\/)hosted(\/|$)/.test(specifier)) offenders.push(`${relative(ROOT, file)} → ${specifier}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
