// MUT-693: the monthly Search Console report's pure parts and its credential-free dry run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLE_ROWS, languageOfPage, monthRange, parseArgs, parseTargets, previousMonth, renderReport, summarize } from '../../search-console-report.mjs';

const SCRIPT = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'search-console-report.mjs');

test('monthRange and previousMonth', () => {
  assert.deepEqual(monthRange('2026-02'), { startDate: '2026-02-01', endDate: '2026-02-28' });
  assert.deepEqual(monthRange('2028-02'), { startDate: '2028-02-01', endDate: '2028-02-29' });
  assert.throws(() => monthRange('2026-13'), /YYYY-MM/);
  assert.equal(previousMonth(new Date('2027-01-15T00:00:00Z')), '2026-12');
});

test('languageOfPage reads the language from the path', () => {
  assert.equal(languageOfPage('https://example.com/help/x'), 'ar');
  assert.equal(languageOfPage('https://example.com/en/help/x'), 'en');
  assert.equal(languageOfPage('https://example.com/he'), 'he');
  assert.equal(languageOfPage('https://example.com/helpful'), 'ar');
});

test('summarize: per language, targets first, then impressions; targets without impressions listed', () => {
  const rows = [
    { keys: ['b', 'https://m.test/help/p'], clicks: 1, impressions: 50 },
    { keys: ['a target', 'https://m.test/help/p'], clicks: 0, impressions: 5 },
    { keys: ['b', 'https://m.test/help/q'], clicks: 2, impressions: 10 },
    { keys: ['en q', 'https://m.test/en/help/p'], clicks: 0, impressions: 1 },
  ];
  const s = summarize(rows, ['A Target', 'missing']);
  assert.deepEqual(s.languages.ar.map((q) => [q.query, q.impressions, q.clicks, q.target]), [['a target', 5, 0, true], ['b', 60, 3, false]]);
  assert.deepEqual(Object.keys(s.languages), ['ar', 'en']);
  assert.deepEqual(s.targetsWithoutImpressions, ['missing']);
  assert.equal(s.pages[0].page, 'https://m.test/help/p');
});

test('parseTargets and parseArgs', () => {
  assert.deepEqual(parseTargets('# c\n\n one \ntwo\n'), ['one', 'two']);
  assert.deepEqual(parseArgs(['--dry-run', '--month', '2026-12']), { dryRun: true, month: '2026-12' });
  assert.throws(() => parseArgs(['--nope']), /unknown argument/);
});

test('--dry-run prints a report with no credentials and writes nothing', () => {
  const run = spawnSync('node', [SCRIPT, '--dry-run', '--month', '2026-12', '--key', '/nonexistent.json'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /# Search Console: 2026-12/);
  assert.match(run.stdout, /Dry run/);
  assert.match(run.stdout, /## Queries: he/);
  const real = renderReport({ month: '2026-12', site: 's', summary: summarize(SAMPLE_ROWS, []) });
  assert.ok(!real.includes('Dry run'));
});

test('a missing key stops with the setup pointer (exit 2)', () => {
  const run = spawnSync('node', [SCRIPT, '--month', '2026-12', '--key', '/nonexistent.json'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /before-release\.md/);
});
