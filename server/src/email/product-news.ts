import type { ProductNewsIssueRecord, UserLocale } from '../repositories/ports.js';
import type { NewsInline, TemplateVars } from './ports.js';

/**
 * MUT-1233 (epic MUT-1222): the words of one month's product-news email, from the issue an operator approved. The body is
 * Markdown of a safe subset only, because the mail frame escapes every value it prints and takes no HTML:
 *
 *   `# Heading`        the first one is the mail's headline; later ones read as a plain paragraph
 *   blank line         ends a paragraph; a paragraph's own line breaks join with a space
 *   `- item` / `* item`  one paragraph each, led by "• "
 *   `**bold**` `_it_` `` `code` ``  the markers are dropped (a mail frame has no inline emphasis)
 *   `[label](https://…)`  the label, then the address to copy (read left to right); any other link keeps only its label
 *
 * Nothing else: no images, no raw HTML (shown as typed), no tracking pixel. `renderNewsMarkdown` is also what the operator's
 * preview shows. MUT-2052 (ADR-745): with MAIL_LINK_TRACKING on, a link to the portal still reads as its own address and opens
 * its tagged `/go` link; the text version keeps the plain address.
 */
export const NEWS_SUBJECT_MAX = 200;
export const NEWS_BODY_MAX = 8000;
export const NEWS_PARAGRAPHS_MAX = 40;
/** `YYYY-MM`, a real month. */
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const LOCALES: readonly UserLocale[] = ['ar', 'en', 'he'];
const LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
const HTTP_URL = /^https?:\/\/[^\s]+$/;

export function parseNewsMonth(value: string): { year: number; month: number } | null {
  const m = MONTH.exec(value);
  return m ? { year: Number(m[1]), month: Number(m[2]) } : null;
}

/** The mail-off-style marks of emphasis, dropped: `**x**`, `__x__`, `*x*`, `_x_` and `` `x` `` read as x. */
function plain(text: string): string {
  return text
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])([*_])(\S(?:.*?\S)?)\2(?=$|[\s).,;:!?])/g, '$1$3')
    .replace(/`([^`]+)`/g, '$1');
}

function inlinesOf(text: string): NewsInline[] {
  const parts: NewsInline[] = [];
  let last = 0;
  const push = (chunk: string) => {
    const cleaned = plain(chunk);
    if (cleaned) parts.push(cleaned);
  };
  for (const match of text.matchAll(LINK)) {
    push(text.slice(last, match.index));
    const [, label, href] = match as unknown as [string, string, string];
    if (HTTP_URL.test(href)) {
      parts.push(`${plain(label)} `, { ltr: href });
    } else push(label);
    last = match.index! + match[0].length;
  }
  push(text.slice(last));
  return parts;
}

export interface RenderedNews {
  headline: string | null;
  paragraphs: NewsInline[][];
}

export function renderNewsMarkdown(markdown: string): RenderedNews {
  let headline: string | null = null;
  const paragraphs: NewsInline[][] = [];
  const blocks = markdown.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
    if (lines.length === 0) continue;
    let prose: string[] = [];
    const flush = () => {
      if (prose.length > 0) paragraphs.push(inlinesOf(prose.join(' ')));
      prose = [];
    };
    for (const line of lines) {
      const heading = /^#{1,6}\s+(.+)$/.exec(line);
      const bullet = /^[-*]\s+(.+)$/.exec(line);
      if (heading) {
        flush();
        if (headline === null) headline = plain(heading[1]!.trim());
        else paragraphs.push(inlinesOf(heading[1]!.trim()));
      } else if (bullet) {
        flush();
        paragraphs.push(['• ', ...inlinesOf(bullet[1]!)]);
      } else prose.push(line);
    }
    flush();
  }
  return { headline, paragraphs: paragraphs.slice(0, NEWS_PARAGRAPHS_MAX) };
}

/** The tagged link for the mail's `link`th link (from 1), or null to leave it as it is (an address outside the portal). */
export type TagLink = (href: string, link: number) => string | null;

function tagLinks(paragraphs: NewsInline[][], tag: TagLink): NewsInline[][] {
  let link = 0;
  return paragraphs.map((parts) =>
    parts.map((part) => {
      if (typeof part === 'string') return part;
      const href = tag(part.ltr, ++link);
      return href ? { ltr: part.ltr, href } : part;
    }),
  );
}

/** The template's variables for one issue in one locale. */
export function newsVarsFor(issue: Pick<ProductNewsIssueRecord, 'month' | 'subject' | 'body'>, locale: UserLocale, offLink: string, tag?: TagLink): TemplateVars['product-news'] {
  const month = parseNewsMonth(issue.month);
  if (!month) throw new Error(`product news month must be YYYY-MM, got ${JSON.stringify(issue.month)}`);
  const { headline, paragraphs } = renderNewsMarkdown(issue.body[locale]);
  return { month, subject: issue.subject[locale].trim(), headline, paragraphs: tag ? tagLinks(paragraphs, tag) : paragraphs, offLink };
}

const complete = (issue: Pick<ProductNewsIssueRecord, 'subject' | 'body'>, locale: UserLocale) => issue.subject[locale].trim().length > 0 && issue.body[locale].trim().length > 0;

/** What stops an issue from being approved: Arabic and English are required, Hebrew is optional; empty means it may be. */
export type NewsProblem = 'month' | 'ar' | 'en' | 'he';

export function approvalProblems(issue: Pick<ProductNewsIssueRecord, 'month' | 'subject' | 'body'>): NewsProblem[] {
  const problems: NewsProblem[] = [];
  if (!parseNewsMonth(issue.month)) problems.push('month');
  for (const locale of ['ar', 'en'] as const) if (!complete(issue, locale)) problems.push(locale);
  // A half-written Hebrew draft (subject without body or the other way round) is not sent as English by mistake.
  if (!complete(issue, 'he') && (issue.subject.he.trim() !== '' || issue.body.he.trim() !== '')) problems.push('he');
  return problems;
}

/**
 * The language one person's mail is written in: theirs, Arabic when they have none we write (ADR-077). Hebrew only while the
 * Hebrew flag is on and the issue has a Hebrew text; otherwise English.
 */
export function newsLocaleOf(userLocale: string | null | undefined, issue: Pick<ProductNewsIssueRecord, 'subject' | 'body'>, hebrew: boolean): UserLocale {
  const wanted = LOCALES.find((l) => (userLocale ?? '').toLowerCase().startsWith(l)) ?? 'ar';
  if (wanted === 'he') return hebrew && complete(issue, 'he') ? 'he' : 'en';
  return wanted;
}

/** The same limits on what an operator pastes, for the route's validation. */
export const NEWS_LIMITS = { subject: NEWS_SUBJECT_MAX, body: NEWS_BODY_MAX } as const;
