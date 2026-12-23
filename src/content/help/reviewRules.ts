import type { HelpLanguage, HelpReview } from './types.ts';

/**
 * MUT-698: the review record's rules, the one source of truth. The page template (catalog.ts, "last reviewed"), the
 * build check (scripts/help-review) and the monthly reminder all read these. Pure and dependency-free (no node, no DOM).
 * A page's "last reviewed" date comes only from reviews.json, never from the page file.
 */
export const REVIEW_INTERVAL_MONTHS = 6;
export const GRACE_DAYS = 30;
export const REVIEWERS: readonly string[] = ['accountant'];
export const OVERRIDE_ENV = 'HELP_REVIEW_OVERRIDE';
/**
 * MUT-2272 (epic MUT-2250): from this day a review entry must come from a recorded approval on the review desk
 * (`decisionId`, `versionHash`, `reviewerName`), and its byline shows that name; `REVIEWERS` no longer gates it. Set to
 * the day the review desk's API is released (docs/operations/before-release.md). Older entries keep rendering as today.
 */
export const REVIEW_DECISION_CUTOFF = '2027-01-01';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const LANGS = ['ar', 'en', 'he'];
const DAY = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface ReviewPage {
  slug: string;
  languages: readonly HelpLanguage[];
}
export type ReviewState = 'ok' | 'due-soon' | 'overdue' | 'blocked';
export interface ReviewStatus {
  slug: string;
  status: ReviewState;
  last: string | null;
  due: string | null;
  daysOverdue: number | null;
  reason: string | null;
}
export interface ReviewCheck {
  ok: boolean;
  failures: string[];
  statuses: ReviewStatus[];
  overrideUsed: boolean;
  override: string | null;
}

export function parseDate(s: unknown): Date | null {
  if (typeof s !== 'string' || !ISO.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}
export function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addMonths(d: Date, n: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last)));
}
export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / DAY);
}

/** Shape rules: append-only history, no duplicates, no future dates, known pages and reviewers. */
export function validateReviews(
  reviews: unknown,
  { knownPages, today, reviewers = REVIEWERS, cutoff = REVIEW_DECISION_CUTOFF }: { knownPages: readonly string[]; today: Date; reviewers?: readonly string[]; cutoff?: string },
): string[] {
  const errors: string[] = [];
  if (!Array.isArray(reviews)) return ['reviews.json must be an array'];
  const seen = new Set<string>();
  let prev: Date | null = null;
  (reviews as HelpReview[]).forEach((r, i) => {
    const at = `reviews[${i}]`;
    const d = parseDate(r?.date);
    if (!d) {
      errors.push(`${at}: date must be YYYY-MM-DD`);
      return;
    }
    if (d > today) errors.push(`${at}: date ${r.date} is in the future`);
    if (prev && d < prev) errors.push(`${at}: dates must not go backwards (append-only)`);
    prev = d;
    if (!knownPages.includes(r.page)) errors.push(`${at}: unknown page "${r.page}"`);
    const fromDesk = r.date >= cutoff || r.decisionId !== undefined;
    if (fromDesk) errors.push(...deskErrors(r, at, r.date >= cutoff));
    else if (!reviewers.includes(r.reviewer)) errors.push(`${at}: unknown reviewer "${r.reviewer}"`);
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

/** MUT-2272: an entry from the review desk names its approval, the version's hash and a consented name. */
function deskErrors(r: HelpReview, at: string, afterCutoff: boolean): string[] {
  const errors: string[] = [];
  const why = afterCutoff ? ` (entries from ${REVIEW_DECISION_CUTOFF} come from a review desk approval)` : '';
  if (typeof r.decisionId !== 'string' || !UUID.test(r.decisionId)) errors.push(`${at}: decisionId is missing${why}`);
  if (typeof r.versionHash !== 'string' || !SHA256.test(r.versionHash)) errors.push(`${at}: versionHash must be the approved version's SHA-256${why}`);
  const names = r.reviewerName && typeof r.reviewerName === 'object' ? Object.entries(r.reviewerName) : [];
  if (!names.length || names.some(([l, n]) => !LANGS.includes(l) || typeof n !== 'string' || !n.trim())) errors.push(`${at}: reviewerName must hold the consented name${why}`);
  if (r.reviewerTitle !== undefined && (typeof r.reviewerTitle !== 'object' || r.reviewerTitle === null || Object.entries(r.reviewerTitle).some(([l, n]) => !LANGS.includes(l) || typeof n !== 'string' || !n.trim()))) errors.push(`${at}: reviewerTitle must be text per language`);
  return errors;
}

export interface ReviewByline {
  date: string;
  name: Partial<Record<HelpLanguage, string>>;
  title: Partial<Record<HelpLanguage, string>> | null;
}

/** MUT-2272: the page's latest review that came from the desk with a consented name, or null (then no name is shown). */
export function bylineOf(slug: string, reviews: readonly HelpReview[]): ReviewByline | null {
  let best: HelpReview | null = null;
  for (const r of reviews) {
    if (r.page !== slug || !r.decisionId || !r.reviewerName || !parseDate(r.date)) continue;
    if (!best || r.date >= best.date) best = r;
  }
  return best ? { date: best.date, name: best.reviewerName!, title: best.reviewerTitle ?? null } : null;
}

/** Last recorded review of a page: the oldest of its languages' latest reviews. null when any is missing. */
export function lastReviewed(page: ReviewPage, reviews: readonly HelpReview[]): Date | null {
  let oldest: Date | null = null;
  for (const lang of page.languages) {
    let latest: Date | null = null;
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
export function pageStatus(page: ReviewPage, reviews: readonly HelpReview[], today: Date): ReviewStatus {
  const last = lastReviewed(page, reviews);
  if (!last) return { slug: page.slug, status: 'blocked', last: null, due: null, daysOverdue: null, reason: 'never reviewed' };
  const due = addMonths(last, REVIEW_INTERVAL_MONTHS);
  const over = daysBetween(due, today);
  const status: ReviewState = over > GRACE_DAYS ? 'blocked' : over > 0 ? 'overdue' : over >= -GRACE_DAYS ? 'due-soon' : 'ok';
  return { slug: page.slug, status, last: fmt(last), due: fmt(due), daysOverdue: over, reason: status === 'blocked' ? `${over} days past due` : null };
}

/** `pages` are the published pages that cite a rule. A blocked one fails the build unless `HELP_REVIEW_OVERRIDE=<ticket>` is set. */
export function checkAll({
  pages,
  reviews,
  today,
  env = {},
}: {
  pages: readonly ReviewPage[];
  reviews: readonly HelpReview[];
  today: Date;
  env?: Record<string, string | undefined>;
}): ReviewCheck {
  const errors = validateReviews(reviews, { knownPages: pages.map((p) => p.slug), today });
  const statuses = pages.map((p) => pageStatus(p, reviews, today));
  const blocked = statuses.filter((s) => s.status === 'blocked');
  const override = env[OVERRIDE_ENV]?.trim() || '';
  const overrideValid = /^[A-Z]+-\d+$/.test(override);
  const overrideUsed = overrideValid && blocked.length > 0 && errors.length === 0;
  const failures = [...errors];
  if (override && !overrideValid) failures.push(`${OVERRIDE_ENV} must be a ticket key like MUT-123`);
  if (blocked.length && !overrideUsed) failures.push(...blocked.map((b) => `${b.slug}: ${b.reason}`));
  return { ok: failures.length === 0, failures, statuses, overrideUsed, override: overrideUsed ? override : null };
}
