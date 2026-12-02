#!/usr/bin/env node
// Fails when a help page that cites tax law is 30 days past its review due date (or never reviewed).
// One urgent release: HELP_REVIEW_OVERRIDE=MUT-123 node scripts/help-review/check-help-review.mjs (env only, nothing stored).
// Usage: [--pages dir] [--reviews file] [--today YYYY-MM-DD]
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkAll, loadCitingPages, parseDate } from './lib.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const pagesDir = arg('pages', `${root}src/content/help/pages`);
const reviewsFile = arg('reviews', `${root}src/content/help/reviews.json`);
const today = parseDate(arg('today', new Date().toISOString().slice(0, 10)));
if (!today) { console.error('invalid --today'); process.exit(2); }

const reviews = existsSync(reviewsFile) ? JSON.parse(readFileSync(reviewsFile, 'utf8')) : [];
const r = checkAll({ pages: loadCitingPages(pagesDir), reviews, today, env: process.env });
for (const s of r.statuses) if (s.status !== 'ok') console.log(`${s.status.padEnd(8)} ${s.slug} (last ${s.last ?? 'never'}, due ${s.due ?? '-'})`);
if (r.overrideUsed) console.warn(`help-review: OVERRIDE ${r.override} used for this run; overdue tax pages ship unreviewed`);
if (!r.ok) { for (const f of r.failures) console.error(`help-review: ${f}`); process.exit(1); }
console.log(`help-review: ok (${r.statuses.length} tax page(s))`);
