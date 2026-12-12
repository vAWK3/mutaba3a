import { PUBLISHED_GUIDES } from '../support/ai/guides.generated.js';
import { wordsOf, type SupportGuide, type SupportGuideText } from '../support/ai/guides-corpus.js';
import { PUBLISHED_HELP_PAGES } from './help-pages.generated.js';

/**
 * MUT-1157: the help the server can answer from, built at API build time from the published help pages and the guides
 * (frozen `src/content` copies, no runtime file read, no network). One index shared with Ask MTB3A (MUT-1159).
 * Matching is plain word overlap, Arabic letters folded, no embeddings and no LLM (MUT-252).
 */
export type HelpLocale = 'ar' | 'en' | 'he';

/** A published help page, flattened (scripts/help-pages.ts). */
export interface HelpPageSource {
  slug: string;
  languages: HelpLocale[];
  title: SupportGuideText;
  lead: SupportGuideText;
  steps: SupportGuideText[];
}

export interface HelpEntry {
  id: string;
  kind: 'page' | 'guide';
  title: SupportGuideText;
  lead: SupportGuideText;
  steps: SupportGuideText[];
  /** The help centre has a page for it (every help page; a guide only when it is for the website). */
  publicSlug: string | null;
  /** A path inside the portal, when the entry has one (an entry may carry `route`); null otherwise. */
  route: string | null;
  /** The locales it is written in. */
  languages: HelpLocale[];
}

const FLOOR_OVERLAP = 2;
const MAX_RESULTS = 3;

type GuideLike = SupportGuide & { surfaces?: readonly string[]; route?: string };

export function buildHelpIndex(pages: readonly HelpPageSource[], guides: readonly GuideLike[]): HelpEntry[] {
  const fromPages = pages.map<HelpEntry>((p) => ({ id: p.slug, kind: 'page', title: p.title, lead: p.lead, steps: p.steps, publicSlug: p.slug, route: null, languages: p.languages }));
  const fromGuides = guides.map<HelpEntry>((g) => ({
    id: g.id,
    kind: 'guide',
    title: g.title,
    lead: g.lead,
    steps: g.steps.map((s) => s.text),
    publicSlug: g.surfaces?.includes('web') ? g.id : null,
    route: g.route ?? null,
    languages: g.title.he ? ['ar', 'en', 'he'] : ['ar', 'en'],
  }));
  // A page and a guide never share a slug (the help catalog refuses it); a page wins here too.
  const seen = new Set(fromPages.map((e) => e.id));
  return [...fromPages, ...fromGuides.filter((e) => !seen.has(e.id))];
}

export const HELP_INDEX: readonly HelpEntry[] = buildHelpIndex(PUBLISHED_HELP_PAGES, PUBLISHED_GUIDES);

/** The text in the asked locale; English when the entry lacks it. */
function pick(text: SupportGuideText, locale: HelpLocale): { value: string; locale: HelpLocale } {
  const asked = text[locale];
  return asked ? { value: asked, locale } : { value: text.en, locale: 'en' };
}

export interface HelpAnswer {
  id: string;
  title: string;
  lead: string;
  steps: string[];
  locale: HelpLocale;
  publicSlug: string | null;
  route: string | null;
}

/**
 * The best-matching entries for a question: words of the question shared with the entry's title (counted double),
 * lead and steps, in the asked locale and English, at least FLOOR_OVERLAP in all. Nothing above the floor = [].
 */
export function searchHelp(index: readonly HelpEntry[], question: string, locale: HelpLocale): HelpAnswer[] {
  const asked = wordsOf(question);
  if (asked.size === 0) return [];
  const scored = index.map((entry) => {
    const inLocale = (t: SupportGuideText) => pick(t, locale).value;
    const title = wordsOf(inLocale(entry.title));
    const rest = wordsOf([inLocale(entry.lead), ...entry.steps.map(inLocale)].join(' '));
    let score = 0;
    for (const w of asked) score += (title.has(w) ? 2 : 0) + (rest.has(w) ? 1 : 0);
    return { entry, score };
  });
  return scored
    .filter((s) => s.score >= FLOOR_OVERLAP)
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
    .slice(0, MAX_RESULTS)
    .map(({ entry }) => {
      const title = pick(entry.title, locale);
      // The whole answer comes in one language: the asked one, or English when the entry lacks it.
      const language = title.locale;
      return { id: entry.id, title: title.value, lead: pick(entry.lead, language).value, steps: entry.steps.map((s) => pick(s, language).value), locale: language, publicSlug: entry.publicSlug, route: entry.route };
    });
}
