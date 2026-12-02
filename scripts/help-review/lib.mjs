// Review record for help pages that cite tax law (MUT-698). Dependency-free.
// A page's "last reviewed" date comes only from reviews.json, never from the page file.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const REVIEW_INTERVAL_MONTHS = 6;
export const GRACE_DAYS = 30;
export const REVIEWERS = ['accountant'];
export const OVERRIDE_ENV = 'HELP_REVIEW_OVERRIDE';
const DAY = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function parseDate(s) {
  if (typeof s !== 'string' || !ISO.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}
export function fmt(d) { return d.toISOString().slice(0, 10); }
export function addMonths(d, n) {
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + n, day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last)));
}
export function daysBetween(a, b) { return Math.round((b - a) / DAY); }

/** Pages that cite a rule: every *.json in dir with citesRule === true. */
export function loadCitingPages(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => {
    const p = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (!p.citesRule) return [];
    return [{ slug: p.slug ?? f.replace(/\.json$/, ''), languages: p.languages ?? ['ar', 'en'] }];
  });
}

/** Shape rules: append-only history, no duplicates, no future dates, known pages and reviewers. */
export function validateReviews(reviews, { knownPages, today, reviewers = REVIEWERS }) {
  const errors = [];
  if (!Array.isArray(reviews)) return ['reviews.json must be an array'];
  const seen = new Set();
  let prev = null;
  reviews.forEach((r, i) => {
    const at = `reviews[${i}]`;
    const d = parseDate(r?.date);
    if (!d) { errors.push(`${at}: date must be YYYY-MM-DD`); return; }
    if (d > today) errors.push(`${at}: date ${r.date} is in the future`);
    if (prev && d < prev) errors.push(`${at}: dates must not go backwards (append-only)`);
    prev = d;
    if (!knownPages.includes(r.page)) errors.push(`${at}: unknown page "${r.page}"`);
    if (!reviewers.includes(r.reviewer)) errors.push(`${at}: unknown reviewer "${r.reviewer}"`);
    if (!/^[A-Z]+-\d+$/.test(r.ticket ?? '')) errors.push(`${at}: ticket must look like MUT-123`);
    if (!Array.isArray(r.languages) || !r.languages.length) errors.push(`${at}: languages must be a non-empty array`);
    if (typeof r.note !== 'string') errors.push(`${at}: note must be a string`);
    for (const l of r.languages ?? []) {
      const k = `${r.page}|${l}|${r.date}`;
      if (seen.has(k)) errors.push(`${at}: duplicate review for ${r.page} (${l}) on ${r.date}`);
      seen.add(k);
    }
  });
  return errors;
}

/** Last recorded review of a page: the oldest of its languages' latest reviews. null when any is missing. */
export function lastReviewed(page, reviews) {
  let oldest = null;
  for (const lang of page.languages) {
    let latest = null;
    for (const r of reviews) {
      if (r.page === page.slug && r.languages.includes(lang)) {
        const d = parseDate(r.date);
        if (d && (!latest || d > latest)) latest = d;
      }
    }
    if (!latest) return null;
    if (!oldest || latest < oldest) oldest = latest;
  }
  return oldest;
}

/** status: ok | due-soon (within 30 days) | overdue (past due, within grace) | blocked (>30 days past due or never reviewed). */
export function pageStatus(page, reviews, today) {
  const last = lastReviewed(page, reviews);
  if (!last) return { slug: page.slug, status: 'blocked', last: null, due: null, daysOverdue: null, reason: 'never reviewed' };
  const due = addMonths(last, REVIEW_INTERVAL_MONTHS);
  const over = daysBetween(due, today);
  const status = over > GRACE_DAYS ? 'blocked' : over > 0 ? 'overdue' : over >= -GRACE_DAYS ? 'due-soon' : 'ok';
  return { slug: page.slug, status, last: fmt(last), due: fmt(due), daysOverdue: over, reason: status === 'blocked' ? `${over} days past due` : null };
}

export function checkAll({ pages, reviews, today, env = {} }) {
  const errors = validateReviews(reviews, { knownPages: pages.map((p) => p.slug), today });
  const statuses = pages.map((p) => pageStatus(p, reviews, today));
  const blocked = statuses.filter((s) => s.status === 'blocked');
  const override = env[OVERRIDE_ENV]?.trim() || '';
  const overrideValid = /^[A-Z]+-\d+$/.test(override);
  const overrideUsed = overrideValid && blocked.length > 0 && errors.length === 0;
  const messages = [];
  if (override && !overrideValid) messages.push(`${OVERRIDE_ENV} must be a ticket key like MUT-123`);
  const failures = [...errors];
  if (messages.length) failures.push(...messages);
  if (blocked.length && !overrideUsed) failures.push(...blocked.map((b) => `${b.slug}: ${b.reason}`));
  return { ok: failures.length === 0, failures, statuses, overrideUsed, override: overrideUsed ? override : null };
}
