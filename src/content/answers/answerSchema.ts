import { ISRAEL, SOURCE_HOSTS, isIsoDate } from '../help/helpPageSchema.ts';
import type { HelpLanguage } from '../help/types.ts';

/**
 * MUT-2254 (ADR-660): the one door an answers-bank file (`src/content/answers/<id>.json`) passes through. Hand-rolled
 * like `helpPageSchema.ts` (the website carries no schema library). It never throws: it returns every problem, so a
 * bad file fails the content test with its field named. Pure and dependency-free, so `node --test`, the Vite config
 * and the prerender load it as is.
 *
 * An answer is shown (page block, FAQPage, llms-full.txt, sitemap lastmod) only when `isBuilt` says so: a `tax` or
 * `place` answer needs `status: reviewed`, a named reviewer, a review date and an official source, and drops out
 * 12 months after that date until it is reviewed again. Basel's override (2026-12-19, ADR-694): a `tax` answer may be
 * `published` with no reviewer until its accountant is named (planned 2026-12-22); it shows "Last updated", never a
 * reviewer, and the status moves to `reviewed` the day the name is added.
 */

export const ANSWER_LANGUAGES: readonly HelpLanguage[] = ['ar', 'en', 'he'];
export const ANSWER_KINDS = ['product', 'tax', 'place'] as const;
export type AnswerKind = (typeof ANSWER_KINDS)[number];
export type AnswerStatus = 'draft' | 'published' | 'reviewed';
/** The sections an answer can be shown in: a tool page, a feature page, or the section's index (no slug). */
export const ANSWER_SECTIONS = ['tools', 'features'] as const;
export type AnswerSection = (typeof ANSWER_SECTIONS)[number];

/**
 * Words per direct answer. English holds 40 to 60; Arabic and Hebrew say the same in fewer words (attached articles
 * and prepositions), so their floor is 30 (MUT-2254 deviation from "40 to 60 in every language").
 */
export const ANSWER_WORDS_MIN: Readonly<Record<HelpLanguage, number>> = { en: 40, ar: 30, he: 30 };
export const ANSWER_WORDS_MAX = 60;
/** A reviewed tax or place answer is shown for this many months after its review. */
export const REVIEW_VALID_MONTHS = 12;

export interface AnswerText {
  q: string;
  /** The direct answer: its first sentence answers the question, 40 to 60 words. */
  a: string;
  /** An optional second paragraph, shown but never part of the FAQPage answer. */
  more?: string;
}

export type AnswerLabel = Readonly<Record<HelpLanguage, string>>;

export interface Answer {
  /** The file name without `.json`. */
  id: string;
  kind: AnswerKind;
  status: AnswerStatus;
  text: Readonly<Record<HelpLanguage, AnswerText>>;
  sources: ReadonlyArray<{ url: string; label: AnswerLabel }>;
  reviewer: { name: string; role: AnswerLabel } | null;
  /** YYYY-MM-DD; the date the answer was last checked. */
  lastReviewed: string | null;
  /** The page it is shown on: a tool or feature page (with `slug`) or the section's index (without). */
  linksTo: { section: AnswerSection; slug?: string };
  /** Place ids the answer covers (kind `place`). */
  places?: readonly string[];
}

export type ParseAnswerResult = { ok: true; answer: Answer } | { ok: false; problems: string[] };

export const ANSWER_ID_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const ANSWER_KEYS = ['kind', 'status', 'ar', 'en', 'he', 'sources', 'reviewer', 'lastReviewed', 'linksTo', 'places'];
const TEXT_KEYS = ['q', 'a', 'more'];

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const isLine = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** Words as a reader counts them: runs of non-space characters. */
export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

const unknownKeys = (at: string, raw: Raw, allowed: readonly string[]) =>
  Object.keys(raw)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${at}: "${key}" is not part of the format`);

function labelProblems(at: string, raw: unknown): string[] {
  if (!isObject(raw)) return [`${at}: needs { ar, en, he }`];
  const problems = unknownKeys(at, raw, ANSWER_LANGUAGES);
  for (const language of ANSWER_LANGUAGES) if (!isLine(raw[language])) problems.push(`${at}: needs a non-empty ${language} line`);
  return problems;
}

function isOfficialSource(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && SOURCE_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

function textProblems(language: HelpLanguage, raw: unknown): string[] {
  if (!isObject(raw)) return [`${language}: needs { q, a }`];
  const problems = unknownKeys(language, raw, TEXT_KEYS);
  for (const key of ['q', 'a'] as const) if (!isLine(raw[key])) problems.push(`${language}.${key}: needs a non-empty line`);
  if (raw.more !== undefined && !isLine(raw.more)) problems.push(`${language}.more: must be a non-empty line when present`);
  if (isLine(raw.a)) {
    const words = wordCount(raw.a);
    if (words < ANSWER_WORDS_MIN[language] || words > ANSWER_WORDS_MAX) problems.push(`${language}.a: ${words} words, wants ${ANSWER_WORDS_MIN[language]} to ${ANSWER_WORDS_MAX}`);
  }
  for (const key of ['q', 'a', 'more'] as const) {
    const value = raw[key];
    if (typeof value !== 'string') continue;
    if (language !== 'he' && ISRAEL.test(value)) problems.push(`${language}.${key}: says "Israel"; say "the Tax Authority"`);
    if (language === 'ar' && value.includes('شوطف')) problems.push(`ar.${key}: the Hebrew loanword شوطف never appears in Arabic; write جاري`);
  }
  return problems;
}

/** Checks one answers-bank file's JSON. `id` is the file name without `.json`. */
export function parseAnswer(id: string, raw: unknown): ParseAnswerResult {
  const problems: string[] = [];
  if (!ANSWER_ID_SHAPE.test(id)) problems.push(`id "${id}": use lower-case ASCII words joined by "-"`);
  if (!isObject(raw)) return { ok: false, problems: [...problems, 'the file is not an object'] };
  problems.push(...unknownKeys('file', raw, ANSWER_KEYS));

  const kind = raw.kind;
  if (!ANSWER_KINDS.includes(kind as AnswerKind)) problems.push(`kind: must be one of ${ANSWER_KINDS.join(', ')}`);
  if (raw.status !== 'draft' && raw.status !== 'published' && raw.status !== 'reviewed') problems.push('status: must be draft, published or reviewed');
  for (const language of ANSWER_LANGUAGES) problems.push(...textProblems(language, raw[language]));

  const sources = raw.sources;
  if (!Array.isArray(sources)) problems.push('sources: must be a list');
  else {
    sources.forEach((source, index) => {
      const at = `sources[${index}]`;
      if (!isObject(source)) return problems.push(`${at}: needs { url, label }`);
      problems.push(...unknownKeys(at, source, ['url', 'label']));
      if (typeof source.url !== 'string' || !/^https:\/\//.test(source.url)) problems.push(`${at}.url: must be an https URL`);
      else if ((kind === 'tax' || kind === 'place') && !isOfficialSource(source.url)) problems.push(`${at}.url: a ${kind} answer cites the authority's own page (${SOURCE_HOSTS.join(', ')})`);
      problems.push(...labelProblems(`${at}.label`, source.label));
    });
    if ((kind === 'tax' || kind === 'place') && sources.length === 0) problems.push(`sources: a ${kind} answer needs an official source`);
  }

  const reviewer = raw.reviewer;
  if (reviewer !== null && reviewer !== undefined) {
    if (!isObject(reviewer)) problems.push('reviewer: needs { name, role } or null');
    else {
      problems.push(...unknownKeys('reviewer', reviewer, ['name', 'role']));
      if (!isLine(reviewer.name)) problems.push('reviewer.name: needs a name');
      problems.push(...labelProblems('reviewer.role', reviewer.role));
    }
  }
  const lastReviewed = raw.lastReviewed;
  if (lastReviewed !== null && lastReviewed !== undefined && !isIsoDate(lastReviewed)) problems.push('lastReviewed: must be YYYY-MM-DD or null');
  if (raw.status === 'reviewed') {
    if (!isIsoDate(lastReviewed)) problems.push('lastReviewed: a reviewed answer needs its review date');
    if ((kind === 'tax' || kind === 'place') && !isObject(reviewer)) problems.push('reviewer: a reviewed tax or place answer needs its named reviewer');
  }

  if (raw.status === 'published') {
    if (kind !== 'tax') problems.push('status: published (reviewer pending) is for tax answers only');
    if (!isIsoDate(lastReviewed)) problems.push('lastReviewed: a published answer needs the date it was last updated');
    if (isObject(reviewer)) problems.push('reviewer: a published answer has none; once it is named, set status reviewed');
    if (Array.isArray(sources) && sources.length === 0) problems.push('sources: a published tax answer needs an official source');
  }

  const linksTo = raw.linksTo;
  if (!isObject(linksTo)) problems.push('linksTo: needs { section, slug? }');
  else {
    problems.push(...unknownKeys('linksTo', linksTo, ['section', 'slug']));
    if (!ANSWER_SECTIONS.includes(linksTo.section as AnswerSection)) problems.push(`linksTo.section: must be one of ${ANSWER_SECTIONS.join(', ')}`);
    if (linksTo.slug !== undefined && (typeof linksTo.slug !== 'string' || !ANSWER_ID_SHAPE.test(linksTo.slug))) problems.push('linksTo.slug: must be a page slug');
  }
  if (raw.places !== undefined && (!Array.isArray(raw.places) || raw.places.some((place) => !isLine(place)))) problems.push('places: must be a list of place ids');
  if (kind === 'place' && !(Array.isArray(raw.places) && raw.places.length > 0)) problems.push('places: a place answer lists its places');

  if (problems.length > 0) return { ok: false, problems };
  const text = Object.fromEntries(ANSWER_LANGUAGES.map((language) => [language, raw[language]])) as unknown as Answer['text'];
  return {
    ok: true,
    answer: {
      id,
      kind: kind as AnswerKind,
      status: raw.status as AnswerStatus,
      text,
      sources: sources as Answer['sources'],
      reviewer: isObject(reviewer) ? (reviewer as unknown as NonNullable<Answer['reviewer']>) : null,
      lastReviewed: typeof lastReviewed === 'string' ? lastReviewed : null,
      linksTo: linksTo as Answer['linksTo'],
      ...(raw.places ? { places: raw.places as string[] } : {}),
    },
  };
}

/** `iso` plus `months`, as YYYY-MM-DD (the day clamps to the month's end). */
export function addMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = index % 12;
  const last = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/**
 * Whether the answer is shown today (`today` YYYY-MM-DD). A product answer is shown once `reviewed`. A tax or place
 * answer also needs a reviewer, a review date and a source, and stops showing 12 months after that date; a `published`
 * tax answer (reviewer pending) needs only its date and source. A draft is
 * never shown; this is the whole gate, so nothing else may decide it.
 */
export function isBuilt(answer: Answer, today: string): boolean {
  if (answer.status === 'draft') return false;
  if (answer.kind === 'product') return answer.status === 'reviewed';
  if (!answer.lastReviewed || answer.sources.length === 0) return false;
  if (answer.status === 'reviewed' && !answer.reviewer) return false;
  return today <= addMonths(answer.lastReviewed, REVIEW_VALID_MONTHS);
}
