import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addMonths, checkAll, loadCitingPages, parseDate, pageStatus, lastReviewed } from '../lib.mjs';

const fx = fileURLToPath(new URL('./fixtures/pages', import.meta.url));
const d = (s) => parseDate(s);
const rev = (page, date, languages = ['ar', 'en'], extra = {}) =>
  ({ page, languages, date, reviewer: 'accountant', ticket: 'MUT-700', note: '', ...extra });
const pages = loadCitingPages(fx);

test('only pages with citesRule are tracked', () => {
  assert.deepEqual(pages.map((p) => p.slug), ['allocation-number', 'credit-note']);
});

test('addMonths clamps month end', () => {
  assert.equal(addMonths(d('2026-08-31'), 6).toISOString().slice(0, 10), '2027-02-28');
});

test('status moves ok -> due-soon -> overdue -> blocked at 6 months and 30 days', () => {
  const p = { slug: 'a', languages: ['ar'] };
  const r = [rev('a', '2026-01-15', ['ar'])]; // due 2026-07-15
  const s = (t) => pageStatus(p, r, d(t)).status;
  assert.equal(s('2026-06-01'), 'ok');
  assert.equal(s('2026-06-20'), 'due-soon');
  assert.equal(s('2026-07-15'), 'due-soon');
  assert.equal(s('2026-07-16'), 'overdue');
  assert.equal(s('2026-08-14'), 'overdue');
  assert.equal(s('2026-08-15'), 'blocked');
});

test('last reviewed is the oldest language; a missing language means never', () => {
  const p = { slug: 'credit-note', languages: ['ar', 'en', 'he'] };
  assert.equal(lastReviewed(p, [rev('credit-note', '2026-03-01')]), null);
  const r = [rev('credit-note', '2026-03-01'), rev('credit-note', '2026-05-01', ['he']), rev('credit-note', '2026-06-01', ['ar'])];
  assert.equal(lastReviewed(p, r).toISOString().slice(0, 10), '2026-03-01');
});

test('a never-reviewed tax page blocks the build', () => {
  const r = checkAll({ pages, reviews: [], today: d('2026-12-02') });
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 2);
});

test('reviewed pages pass', () => {
  const reviews = [rev('allocation-number', '2026-11-20'), rev('credit-note', '2026-11-20', ['ar', 'en', 'he'])];
  assert.equal(checkAll({ pages, reviews, today: d('2026-12-02') }).ok, true);
});

test('override with a ticket key lets a blocked build through, and is reported', () => {
  const r = checkAll({ pages, reviews: [], today: d('2026-12-02'), env: { HELP_REVIEW_OVERRIDE: 'MUT-999' } });
  assert.equal(r.ok, true);
  assert.equal(r.override, 'MUT-999');
});

test('override must be a ticket key; it never excuses shape errors', () => {
  assert.equal(checkAll({ pages, reviews: [], today: d('2026-12-02'), env: { HELP_REVIEW_OVERRIDE: 'yes' } }).ok, false);
  const bad = [rev('allocation-number', '2027-01-01')];
  assert.equal(checkAll({ pages, reviews: bad, today: d('2026-12-02'), env: { HELP_REVIEW_OVERRIDE: 'MUT-999' } }).ok, false);
});

test('shape: future date, backwards order, duplicate, unknown page and reviewer', () => {
  const t = d('2026-12-02');
  const errs = (reviews) => checkAll({ pages, reviews, today: t }).failures.join('\n');
  assert.match(errs([rev('allocation-number', '2027-01-01')]), /future/);
  assert.match(errs([rev('allocation-number', '2026-05-01'), rev('allocation-number', '2026-04-01')]), /backwards/);
  assert.match(errs([rev('allocation-number', '2026-05-01'), rev('allocation-number', '2026-05-01')]), /duplicate/);
  assert.match(errs([rev('nope', '2026-05-01')]), /unknown page/);
  assert.match(errs([rev('allocation-number', '2026-05-01', ['ar'], { reviewer: 'bob' })]), /unknown reviewer/);
});

test('CLI exits 1 when blocked, 0 with override, and reminder dry-run prints the inbox command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hr-'));
  const rf = join(dir, 'reviews.json');
  writeFileSync(rf, '[]');
  const base = ['--pages', fx, '--reviews', rf, '--today', '2026-12-02'];
  const cli = fileURLToPath(new URL('../check-help-review.mjs', import.meta.url));
  const rem = fileURLToPath(new URL('../remind-help-review.mjs', import.meta.url));
  const env = { ...process.env, HELP_REVIEW_OVERRIDE: '' };
  assert.equal(spawnSync('node', [cli, ...base], { env }).status, 1);
  assert.equal(spawnSync('node', [cli, ...base], { env: { ...env, HELP_REVIEW_OVERRIDE: 'MUT-999' } }).status, 0);
  const out = spawnSync('node', [rem, ...base, '--dry-run'], { encoding: 'utf8' });
  assert.equal(out.status, 0);
  assert.match(out.stdout, /inbox add .*allocation-number/);
});

// The build step (scripts/prerender-web.mjs) calls checkHelpReview on the real catalog; the template reads the same rules.
import { mkdirSync, cpSync } from 'node:fs';
import { checkHelpReview } from '../../prerender/lib.mjs';
import { lastReviewedOf } from '../../../src/content/help/catalog.ts';

function contentDir(pages, reviews) {
  const dir = mkdtempSync(join(tmpdir(), 'help-content-'));
  mkdirSync(join(dir, 'pages'));
  const base = JSON.parse(JSON.stringify(JSON.parse(readFileSync(join(realContent, 'pages/what-is-an-allocation-number.json'), 'utf8'))));
  for (const [slug, patch] of Object.entries(pages)) writeFileSync(join(dir, 'pages', `${slug}.json`), JSON.stringify({ ...base, slug, ...patch }));
  writeFileSync(join(dir, 'reviews.json'), JSON.stringify(reviews));
  return dir;
}
import { readFileSync } from 'node:fs';
const realContent = fileURLToPath(new URL('../../../src/content/help', import.meta.url));
const today = new Date('2026-12-02T10:00:00Z');

test('build check: a published page that cites a rule and was never reviewed fails; a draft or a non-citing page does not', () => {
  const dir = contentDir({ 'rule-pub': { status: 'published', citesRule: true }, 'rule-draft': { status: 'draft', citesRule: true }, 'plain-pub': { status: 'published', citesRule: false } }, []);
  const r = checkHelpReview(dir, { today, env: {} });
  assert.equal(r.ok, false);
  assert.deepEqual(r.failures, ['rule-pub: never reviewed']);
});

test('build check: reviewed passes; 30 days past due fails; the override env lets it through and is reported', () => {
  const pg = { 'rule-pub': { status: 'published', citesRule: true } };
  const all = ['ar', 'en', 'he'];
  assert.equal(checkHelpReview(contentDir(pg, [rev('rule-pub', '2026-11-01', all)]), { today, env: {} }).ok, true);
  const old = contentDir(pg, [rev('rule-pub', '2026-03-01', all)]); // due 2026-09-01, blocked after 2026-10-01
  assert.equal(checkHelpReview(old, { today, env: {} }).ok, false);
  const o = checkHelpReview(old, { today, env: { HELP_REVIEW_OVERRIDE: 'MUT-999' } });
  assert.equal(o.ok, true);
  assert.equal(o.overrideUsed, true);
});

test('one source: the template date and the check agree on the last review', () => {
  const p = { slug: 'x', languages: ['ar', 'en'] };
  const r = [rev('x', '2026-02-03'), rev('x', '2026-05-06', ['ar'])];
  assert.equal(lastReviewedOf(p, r), '2026-02-03');
  assert.equal(lastReviewed(p, r).toISOString().slice(0, 10), lastReviewedOf(p, r));
});
