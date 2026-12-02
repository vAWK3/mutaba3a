#!/usr/bin/env node
// Monthly hook: puts one item in Basel's inbox when tax pages are due within 30 days, overdue or never reviewed.
// Schedule it monthly (cron or the epic-ops autopilot). --dry-run prints the command instead of running it.
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadCitingPages, pageStatus, parseDate } from './lib.mjs';
import { readHelpCatalog } from '../prerender/lib.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const today = parseDate(arg('today', new Date().toISOString().slice(0, 10)));
const reviewsFile = arg('reviews', `${root}src/content/help/reviews.json`);
const reviews = existsSync(reviewsFile) ? JSON.parse(readFileSync(reviewsFile, 'utf8')) : [];
const pages = process.argv.includes('--pages')
  ? loadCitingPages(arg('pages', ''))
  : readHelpCatalog(`${root}src/content/help`, {}).pages.filter((p) => p.status === 'published' && p.citesRule);
const need = pages.map((p) => pageStatus(p, reviews, today)).filter((s) => s.status !== 'ok');
if (!need.length) { console.log('help-review reminder: nothing due'); process.exit(0); }

const list = need.map((s) => `${s.slug} (${s.status}${s.due ? `, due ${s.due}` : ''})`).join('; ');
const args = ['inbox', 'add', '--kind', 'decision', '--project', 'mtb3a', '--key', 'MUT-698',
  '--title', 'Accountant review of tax help pages',
  '--question', `Ask the accountant to review: ${list}. Then record it in reviews.json.`,
  '--option', 'A=Review requested', '--option', 'B=Not now', '--recommended', 'A',
  '--unblocks', 'Release build fails 30 days after a due date', '--asked-by', 'help-review reminder'];
if (process.argv.includes('--dry-run')) { console.log(['away', ...args].join(' ')); process.exit(0); }
const bin = arg('away', `${homedir()}/Work/tools/epic-ops/bin/away`);
process.exit(spawnSync(bin, args, { stdio: 'inherit' }).status ?? 1);
