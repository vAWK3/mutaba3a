#!/usr/bin/env node
// MUT-693: the monthly Search Console report for the website.
//
//   node scripts/search-console-report.mjs --month 2026-12 [--dry-run] [--key <service-account.json>]
//        [--site sc-domain:<apex>] [--targets docs/seo/target-queries.txt] [--out docs/seo/reports]
//
// Read only (webmasters.readonly). Writes docs/seo/reports/YYYY-MM.md: pages with impressions, and per language
// (from the page path: /en/, /he/, else ar) the impressions and clicks per query, the target queries first.
// `--dry-run` needs no credentials: it uses a small built-in sample, prints the report and writes nothing, so the
// script can be tried before the service account exists. The key lives in ~/Work/_keys/barmajiyat/, never in the
// repo. Dependency-free (node:crypto signs the service account's JWT). Setup: docs/operations/before-release.md.
import { createSign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_KEY = join(homedir(), 'Work/_keys/barmajiyat/search-console.json');
// The apex comes from the one hosts file (MUT-326), never written here.
const DEFAULT_SITE = `sc-domain:${JSON.parse(readFileSync(join(ROOT, 'config/hosts.json'), 'utf8')).production.domain}`;
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const API = 'https://www.googleapis.com/webmasters/v3/sites';

/** First and last day of `month` (YYYY-MM) as YYYY-MM-DD. */
export function monthRange(month) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month ?? '');
  if (!match) throw new Error(`--month must be YYYY-MM, got "${month}"`);
  const year = Number(match[1]);
  const m = Number(match[2]);
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { startDate: `${month}-01`, endDate: `${month}-${String(last).padStart(2, '0')}` };
}

/** The previous month of `date`, YYYY-MM (the default report month). */
export function previousMonth(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The page's language from its URL path: /en/…, /he/…, else Arabic (the root language). */
export function languageOfPage(url) {
  let pathname;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return 'ar';
  }
  const prefix = /^\/(en|he)(?=\/|$)/.exec(pathname)?.[1];
  return prefix ?? 'ar';
}

/** Target queries from a file: one per line, `#` comments and blank lines ignored. */
export function parseTargets(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

/** `rows` of the API (keys = [query, page]) grouped by language, targets first, then by impressions. */
export function summarize(rows, targets = []) {
  const byLanguage = {};
  const pages = new Map();
  for (const row of rows) {
    const [query, page] = row.keys;
    const language = languageOfPage(page);
    const list = (byLanguage[language] ??= new Map());
    const entry = list.get(query) ?? { query, clicks: 0, impressions: 0 };
    entry.clicks += row.clicks;
    entry.impressions += row.impressions;
    list.set(query, entry);
    const p = pages.get(page) ?? { page, clicks: 0, impressions: 0 };
    p.clicks += row.clicks;
    p.impressions += row.impressions;
    pages.set(page, p);
  }
  const wanted = new Set(targets.map((t) => t.toLowerCase()));
  const order = (a, b) => {
    const ta = wanted.has(a.query.toLowerCase()) ? 0 : 1;
    const tb = wanted.has(b.query.toLowerCase()) ? 0 : 1;
    return ta - tb || b.impressions - a.impressions || a.query.localeCompare(b.query);
  };
  const languages = Object.fromEntries(
    ['ar', 'en', 'he'].filter((l) => byLanguage[l]).map((l) => [l, [...byLanguage[l].values()].sort(order).map((e) => ({ ...e, target: wanted.has(e.query.toLowerCase()) }))]),
  );
  const seen = new Set(rows.map((r) => r.keys[0].toLowerCase()));
  return {
    languages,
    pages: [...pages.values()].sort((a, b) => b.impressions - a.impressions || a.page.localeCompare(b.page)),
    targetsWithoutImpressions: targets.filter((t) => !seen.has(t.toLowerCase())),
  };
}

const cell = (text) => String(text).replace(/\|/g, '\\|');

/** The Markdown report. `limit` caps the queries listed per language. */
export function renderReport({ month, site, summary, limit = 25, dryRun = false }) {
  const lines = [`# Search Console: ${month}`, '', `Property \`${site}\`.${dryRun ? ' **Dry run: sample data, not real numbers.**' : ''}`, ''];
  lines.push(`## Pages with impressions (${summary.pages.length})`, '');
  if (summary.pages.length === 0) lines.push('None.', '');
  else {
    lines.push('| Page | Impressions | Clicks |', '|---|---:|---:|');
    for (const p of summary.pages) lines.push(`| ${cell(p.page)} | ${p.impressions} | ${p.clicks} |`);
    lines.push('');
  }
  for (const [language, queries] of Object.entries(summary.languages)) {
    lines.push(`## Queries: ${language}`, '', '| Query | Impressions | Clicks | |', '|---|---:|---:|---|');
    for (const q of queries.slice(0, limit)) lines.push(`| ${cell(q.query)} | ${q.impressions} | ${q.clicks} | ${q.target ? 'target' : ''} |`);
    lines.push('');
  }
  if (summary.targetsWithoutImpressions.length > 0) {
    lines.push('## Target queries with no impressions', '', ...summary.targetsWithoutImpressions.map((t) => `- ${t}`), '');
  }
  // MUT-2265: AI assistants send no Search Console rows; their visits are counted in PostHog (cookieless)
  lines.push('## AI assistant visits', '', 'Not in Search Console: read PostHog project 304889, dashboard "Website → app", `landing_page_viewed` filtered `ref_kind = ai`, split by `ai_source`.', '');
  return lines.join('\n');
}

/** A built-in sample for `--dry-run`. */
export const SAMPLE_ROWS = [
  { keys: ['ما هو رقم التخصيص', 'https://example.com/help/what-is-an-allocation-number'], clicks: 3, impressions: 120 },
  { keys: ['מספר הקצאה', 'https://example.com/he/help/what-is-an-allocation-number'], clicks: 1, impressions: 80 },
  { keys: ['allocation number', 'https://example.com/en/help/what-is-an-allocation-number'], clicks: 0, impressions: 15 },
];

const b64url = (input) => Buffer.from(input).toString('base64url');

/** A Google service account's access token: a signed JWT exchanged at the token endpoint. */
export async function accessToken(key, fetchFn = fetch, now = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri ?? 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const signature = createSign('RSA-SHA256').update(`${header}.${claim}`).sign(key.private_key, 'base64url');
  const res = await fetchFn(key.token_uri ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claim}.${signature}` }),
  });
  if (!res.ok) throw new Error(`token request failed: ${res.status}`);
  return (await res.json()).access_token;
}

/** Every (query, page) row of the month, paged 25000 at a time. */
export async function fetchRows({ token, site, startDate, endDate }, fetchFn = fetch) {
  const rows = [];
  for (let startRow = 0; ; startRow += 25000) {
    const res = await fetchFn(`${API}/${encodeURIComponent(site)}/searchAnalytics/query`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ startDate, endDate, dimensions: ['query', 'page'], rowLimit: 25000, startRow }),
    });
    if (!res.ok) throw new Error(`Search Console query failed: ${res.status}`);
    const page = (await res.json()).rows ?? [];
    rows.push(...page);
    if (page.length < 25000) return rows;
  }
}

export function parseArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') args.dryRun = true;
    else if (['--month', '--key', '--site', '--targets', '--out'].includes(arg)) args[arg.slice(2)] = argv[++i];
    else throw new Error(`unknown argument ${arg}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const month = args.month ?? previousMonth();
  const range = monthRange(month);
  const site = args.site ?? DEFAULT_SITE;
  const targetsFile = args.targets ?? join(ROOT, 'docs/seo/target-queries.txt');
  const targets = existsSync(targetsFile) ? parseTargets(readFileSync(targetsFile, 'utf8')) : [];
  let rows = SAMPLE_ROWS;
  if (!args.dryRun) {
    const keyFile = args.key ?? DEFAULT_KEY;
    if (!existsSync(keyFile)) {
      console.error(`No service account key at ${keyFile}. Setup: docs/operations/before-release.md (Search Console report). Try --dry-run.`);
      process.exit(2);
    }
    const token = await accessToken(JSON.parse(readFileSync(keyFile, 'utf8')));
    rows = await fetchRows({ token, site, ...range });
  }
  const report = renderReport({ month, site, summary: summarize(rows, targets), dryRun: args.dryRun });
  if (args.dryRun) {
    console.log(report);
    return;
  }
  const outDir = resolve(ROOT, args.out ?? 'docs/seo/reports');
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `${month}.md`);
  writeFileSync(file, `${report}\n`);
  console.log(`wrote ${file}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
