import { guideToHelpPage } from './guidePages.ts';
import { parseHelpPage } from './helpPageSchema.ts';
import type { HelpCluster, HelpLanguage, HelpPage, HelpReview } from './types.ts';

/**
 * MUT-692 (plans T1, T4, T5): every help page the build shows, read once from the page files and the review record.
 * The client (`index.ts`, an eager glob), the Vite config (the sitemap) and the prerender (the page list) all build it
 * with `helpCatalog`, so adding a page is adding a file. Pure and dependency-free.
 *
 * Draft pages are left out unless `includeDrafts` (the QA build, `VITE_HELP_DRAFTS=1`): "pages in draft status are
 * not built" in production.
 */

export const CLUSTER_ORDER: readonly HelpCluster[] = ['allocation', 'documents', 'receipts'];

/** The environment variable that builds draft pages too (release QA's web-built app sets it; production never does). */
export const HELP_DRAFTS_ENV = 'VITE_HELP_DRAFTS';

export interface HelpFile {
  /** The file name, `<slug>.json`. */
  name: string;
  /** Its parsed JSON. */
  json: unknown;
}

export interface HelpCatalogInput {
  files: readonly HelpFile[];
  /** The guide files (`src/content/guides/<id>.json`): those for the website become how-to pages (MUT-678). */
  guides?: readonly HelpFile[];
  reviews: readonly HelpReview[];
  includeDrafts?: boolean;
}

export interface HelpTopic {
  cluster: HelpCluster;
  pages: HelpPage[];
}

export interface HelpCatalog {
  /** Every page the build shows, in index order. */
  pages: readonly HelpPage[];
  /** Problems in the files, by file name: the content test fails on any; the build skips that file. */
  problems: Readonly<Record<string, readonly string[]>>;
  page(slug: string): HelpPage | undefined;
  /** The languages the help centre has: any with at least one page. Its index exists in exactly these. */
  languages: readonly HelpLanguage[];
  /** The topics with a page in `language`, in their fixed order, each with its pages in that language. */
  topics(language: HelpLanguage): HelpTopic[];
  /** The topics that have pages, but none in `language` (the Hebrew index names them in one line). */
  topicsWithout(language: HelpLanguage): HelpCluster[];
  /** The page's `related` slugs that exist in `language`. */
  related(page: HelpPage, language: HelpLanguage): HelpPage[];
  /** The page's last recorded review (MUT-698), YYYY-MM-DD, or null. Only a page that cites a rule shows it. */
  lastReviewed(page: HelpPage): string | null;
  /** The earliest recorded review of the page in any language (MUT-693: Article datePublished), or null. */
  firstReviewed(page: HelpPage): string | null;
}

const TYPE_RANK: Readonly<Record<HelpPage['type'], number>> = { explainer: 0, howto: 1, qa: 2 };

/** Explainers first, then how-tos, then questions; then by slug, so the order never depends on the file system. */
function indexOrder(a: HelpPage, b: HelpPage): number {
  if (a.type !== b.type) return TYPE_RANK[a.type] - TYPE_RANK[b.type];
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/**
 * MUT-698's rule (scripts/help-review/lib.mjs `lastReviewed`): the oldest of each of the page's languages' latest
 * review, so a page is as reviewed as its least-reviewed language; null when any language has none.
 */
export function lastReviewedOf(page: Pick<HelpPage, 'slug' | 'languages'>, reviews: readonly HelpReview[]): string | null {
  let oldest: string | null = null;
  for (const language of page.languages) {
    let latest: string | null = null;
    for (const review of reviews) {
      if (review.page !== page.slug || !review.languages.includes(language)) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(review.date) && (latest === null || review.date > latest)) latest = review.date;
    }
    if (latest === null) return null;
    if (oldest === null || latest < oldest) oldest = latest;
  }
  return oldest;
}

/** The earliest dated review of `slug`, YYYY-MM-DD, or null (MUT-693). */
export function firstReviewedOf(slug: string, reviews: readonly HelpReview[]): string | null {
  let first: string | null = null;
  for (const review of reviews) {
    if (review.page === slug && /^\d{4}-\d{2}-\d{2}$/.test(review.date) && (first === null || review.date < first)) first = review.date;
  }
  return first;
}

export function helpCatalog({ files, guides = [], reviews, includeDrafts = false }: HelpCatalogInput): HelpCatalog {
  const problems: Record<string, string[]> = {};
  const parsed: HelpPage[] = [];
  for (const { name, json } of files) {
    if (!name.endsWith('.json')) continue;
    const result = parseHelpPage(json, name.slice(0, -'.json'.length));
    if (result.ok) parsed.push(result.page);
    else problems[name] = result.problems;
  }
  for (const { name, json } of guides) {
    if (!name.endsWith('.json')) continue;
    const result = guideToHelpPage(json, name.slice(0, -'.json'.length));
    if (!result.ok) problems[`guides/${name}`] = result.problems;
    else if (result.page) parsed.push(result.page);
  }
  const clash = parsed.map((page) => page.slug).filter((slug, i, all) => all.indexOf(slug) !== i);
  for (const slug of new Set(clash)) problems[`${slug}.json`] = [...(problems[`${slug}.json`] ?? []), `the slug "${slug}" is both a help page and a guide`];
  const pages = parsed.filter((page) => includeDrafts || page.status === 'published').sort(indexOrder);
  const bySlug = new Map(pages.map((page) => [page.slug, page]));
  const has = (page: HelpPage, language: HelpLanguage) => page.languages.includes(language);
  const languages = (['ar', 'en', 'he'] as const).filter((language) => pages.some((page) => has(page, language)));

  return {
    pages,
    problems,
    page: (slug) => bySlug.get(slug),
    languages,
    topics: (language) =>
      CLUSTER_ORDER.map((cluster) => ({ cluster, pages: pages.filter((page) => page.cluster === cluster && has(page, language)) })).filter(
        (topic) => topic.pages.length > 0,
      ),
    topicsWithout: (language) =>
      CLUSTER_ORDER.filter((cluster) => {
        const inCluster = pages.filter((page) => page.cluster === cluster);
        return inCluster.length > 0 && !inCluster.some((page) => has(page, language));
      }),
    related: (page, language) =>
      page.related.map((slug) => bySlug.get(slug)).filter((other): other is HelpPage => other !== undefined && has(other, language)),
    lastReviewed: (page) => lastReviewedOf(page, reviews),
    firstReviewed: (page) => firstReviewedOf(page.slug, reviews),
  };
}
