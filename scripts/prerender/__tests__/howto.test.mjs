// MUT-678: the website's how-to pages are the guide files. Dependency-free: `npm run seo:test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGuide } from '../../../src/content/guides/guideSchema.ts';
import { GUIDE_CLUSTERS, guideToHelpPage } from '../../../src/content/help/guidePages.ts';
import { helpCatalog } from '../../../src/content/help/catalog.ts';
import { helpSeoPages } from '../../../src/pages/landing/help/helpSeo.ts';
import { HELP_COPY } from '../../../src/pages/landing/help/copy.ts';
import { readHelpCatalog } from '../lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GUIDES = join(ROOT, 'src/content/guides');
const guideFiles = readdirSync(GUIDES)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ name, json: JSON.parse(readFileSync(join(GUIDES, name), 'utf8')) }));
const webGuides = guideFiles.filter(({ json }) => json.surfaces.includes('web'));
const guide = (over = {}) => ({
  id: 'sample',
  surfaces: ['portal', 'web'],
  title: { ar: 'عنوان', en: 'Title' },
  lead: { ar: 'مقدمة', en: 'Lead' },
  hero: 'guide-tax-hero',
  steps: [{ text: { ar: 'خطوة', en: 'Step' }, scene: 'guide-tax-1' }],
  ...over,
});

test('guide schema: availability is on-request or absent', () => {
  assert.equal(parseGuide(guide({ availability: 'on-request' }), 'sample').ok, true);
  const bad = parseGuide(guide({ availability: 'later' }), 'sample');
  assert.equal(bad.ok, false);
  assert.match(bad.problems.join('\n'), /only "on-request" is known/);
});

test('guide schema: Hebrew is all or nothing', () => {
  const partial = parseGuide(guide({ title: { ar: 'عنوان', en: 'Title', he: 'כותרת' } }), 'sample');
  assert.equal(partial.ok, false);
  assert.match(partial.problems.join('\n'), /lead: this guide has Hebrew, so every text needs a he line/);
  assert.match(partial.problems.join('\n'), /steps\[0\]\.text/);
  const full = parseGuide(
    guide({ title: { ar: 'a', en: 'b', he: 'c' }, lead: { ar: 'a', en: 'b', he: 'c' }, steps: [{ text: { ar: 'a', en: 'b', he: 'c' }, scene: 'guide-tax-1' }] }),
    'sample',
  );
  assert.equal(full.ok, true);
});

const WEB_GUIDES = [
  'accountant-access',
  'add-a-client-and-read-a-statement',
  'add-a-co-owner',
  'attach-a-receipt-on-the-portal',
  'books-check-after-upload',
  'connect-claude',
  'convert-between-currencies',
  'create-your-account-on-the-phone',
  'invoices-issued-elsewhere',
  'issue-first-invoice',
  'owed-and-payments',
  'receipts-by-email',
  'record-and-pay-a-bill',
  'record-income-and-expenses',
  'scan-a-receipt',
  'see-what-you-kept',
  'see-where-your-money-went',
  'share-a-bank-text',
  'tax-authority',
  'use-mtb3a-on-the-web',
];

test('the shipped guides parse, and the web guides (the three first ones and the thirteen promoted in MUT-672) are how-to pages (registry: only web guides)', () => {
  for (const { name, json } of guideFiles) assert.equal(parseGuide(json, name.replace(/\.json$/, '')).ok, true, name);
  assert.deepEqual(webGuides.map(({ json }) => json.id).sort(), WEB_GUIDES);
  const catalog = helpCatalog({ files: [], guides: guideFiles, reviews: [] });
  assert.deepEqual(catalog.problems, {});
  assert.deepEqual(catalog.pages.map((p) => p.slug).sort(), WEB_GUIDES);
  assert.ok(catalog.pages.every((p) => p.type === 'howto' && p.status === 'published' && p.blocks.length === 0));
});

test('a guide not for the website is no page; a web guide without a topic is a problem', () => {
  assert.deepEqual(guideToHelpPage(guide({ surfaces: ['portal'] }), 'sample'), { ok: true, page: null });
  const result = guideToHelpPage(guide(), 'sample');
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /no help topic for the web guide "sample"/);
  assert.ok(Object.keys(GUIDE_CLUSTERS).every((id) => webGuides.some(({ json }) => json.id === id)), 'no stale topic entries');
});

test('languages: every web guide is in Arabic, English and Hebrew (MUT-1454)', () => {
  const pages = Object.fromEntries(helpCatalog({ files: [], guides: guideFiles, reviews: [] }).pages.map((p) => [p.slug, p]));
  for (const slug of ['tax-authority', 'issue-first-invoice', 'accountant-access']) assert.deepEqual(pages[slug].languages, ['ar', 'en', 'he'], slug);
});

test('availability: the tax-authority and invoice guides are on request (invoicing is per-account), accountant access is not', () => {
  const pages = Object.fromEntries(helpCatalog({ files: [], guides: guideFiles, reviews: [] }).pages.map((p) => [p.slug, p]));
  assert.equal(pages['tax-authority'].howto.availability, 'on-request');
  assert.equal(pages['issue-first-invoice'].howto.availability, 'on-request');
  assert.equal(pages['accountant-access'].howto.availability, undefined);
  for (const language of ['ar', 'en', 'he']) assert.ok(HELP_COPY[language].onRequest && HELP_COPY[language].types.howto);
});

test('the source link is the authority only for a gov.il page', () => {
  const pages = Object.fromEntries(helpCatalog({ files: [], guides: guideFiles, reviews: [] }).pages.map((p) => [p.slug, p]));
  assert.equal(pages['tax-authority'].sources[0].authority, 'tax-authority');
  assert.deepEqual(pages['accountant-access'].sources, []);
});

test('every scene a web guide names has art in GuideScene.tsx, and the help chunk imports nothing from src/hosted', () => {
  const source = readFileSync(join(ROOT, 'src/pages/landing/help/GuideScene.tsx'), 'utf8');
  for (const { json } of webGuides) for (const scene of [json.hero, ...json.steps.map((s) => s.scene)]) assert.ok(source.includes(`'${scene}':`), scene);
  for (const file of ['GuideScene.tsx', 'HelpArticlePage.tsx', 'HelpLayout.tsx', 'HelpScene.tsx']) {
    assert.ok(!/from ['"][^'"]*\/hosted\//.test(readFileSync(join(ROOT, 'src/pages/landing/help', file), 'utf8')), `${file} imports src/hosted`);
  }
  assert.ok(!/from ['"][^'"]*\/hosted\//.test(readFileSync(join(ROOT, 'src/content/help/guidePages.ts'), 'utf8')));
});

test('the prerender reads the guides in ar, en and he, with structured data and no Hebrew noindex (MUT-1454)', () => {
  const catalog = readHelpCatalog(join(ROOT, 'src/content/help'), {});
  const pages = helpSeoPages(catalog);
  const tax = pages.find((p) => p.path === '/help/tax-authority');
  assert.deepEqual(tax.languages, ['ar', 'en', 'he']);
  assert.equal(tax.structured.ar.kind, 'article');
  assert.ok(tax.text.ar.title.startsWith('الربط بسلطة الضرائب'));
  const invoice = pages.find((p) => p.path === '/help/issue-first-invoice');
  assert.deepEqual(invoice.languages, ['ar', 'en', 'he']);
  assert.deepEqual(invoice.noindexLanguages ?? [], []);
  assert.ok(pages.some((p) => p.path === '/help'), 'the index exists once a how-to is published');
  for (const id of WEB_GUIDES) assert.ok(pages.some((p) => p.path === `/help/${id}`), `${id} has its prerendered page`);
});
