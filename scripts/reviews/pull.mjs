#!/usr/bin/env node
// MUT-2272: append approved content reviews to src/content/help/reviews.json (the website's review record), only
// with consented names. Usage: node scripts/reviews/pull.mjs [--since 2026-12-01T00:00:00Z] [--dry-run]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { adminToken, api, arg, mergeApproved } from './lib.mjs';
import { readHelpCatalog } from '../prerender/lib.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const file = `${root}src/content/help/reviews.json`;
const reviews = JSON.parse(readFileSync(file, 'utf8'));
const since = arg(process.argv, 'since', '2026-12-01T00:00:00Z');
const catalog = readHelpCatalog(`${root}src/content/help`, {});
const languages = new Map(catalog.pages.map((p) => [p.slug, p.languages]));
const call = api({ token: adminToken() });
const { items } = await call('GET', `/admin/v1/reviews/approved?since=${encodeURIComponent(since)}&limit=500`);
const r = mergeApproved(reviews, items.filter((i) => i.kind === 'content'), { helpSlugs: [...languages.keys()], languagesOf: (slug) => languages.get(slug) ?? ['ar', 'en', 'he'] });
for (const s of r.skipped) console.warn(`skipped ${s.decisionId}: ${s.reason}${s.contextUrl ? ` (${s.contextUrl})` : ''}`);
for (const a of r.added) console.log(`added ${a.page} ${a.date} (decision ${a.decisionId})`);
if (!process.argv.includes('--dry-run') && r.added.length) writeFileSync(file, `${JSON.stringify(r.reviews, null, 2)}\n`);
console.log(`${r.added.length} added${process.argv.includes('--dry-run') ? ' (dry run)' : ''}`);
