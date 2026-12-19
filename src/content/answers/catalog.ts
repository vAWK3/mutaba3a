import { parseAnswer, isBuilt, type Answer } from './answerSchema.ts';

/**
 * MUT-2254 (ADR-660): the answers bank as the website uses it. One catalog feeds the visible answer blocks, the
 * FAQPage JSON-LD, `llms-full.txt` and the sitemap `lastmod`, so none of them can say more than the page shows.
 * Pure and dependency-free (the Vite config, the prerender and `node --test` load it as is).
 */

export interface AnswersCatalog {
  /** Every parsed answer, drafts included (the content tests read this). */
  all: readonly Answer[];
  /** The answers shown today, by id. */
  built: readonly Answer[];
  /** `file: problem` lines; the caller fails the build on any. */
  problems: readonly string[];
}

export interface AnswerFile {
  /** The file name, `<id>.json`. */
  name: string;
  json: unknown;
}

/** Today as YYYY-MM-DD (UTC): the one clock the 12-month review window reads. */
export const todayIso = (now: Date = new Date()): string => now.toISOString().slice(0, 10);

export function answersCatalog({ files, today = todayIso() }: { files: readonly AnswerFile[]; today?: string }): AnswersCatalog {
  const all: Answer[] = [];
  const problems: string[] = [];
  for (const { name, json } of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    const result = parseAnswer(name.replace(/\.json$/, ''), json);
    if (result.ok) all.push(result.answer);
    else problems.push(...result.problems.map((problem) => `${name}: ${problem}`));
  }
  return { all, built: all.filter((answer) => isBuilt(answer, today)), problems };
}

/** The root path of the page an answer is shown on. */
export function answerPagePath(answer: Pick<Answer, 'linksTo'>): string {
  return `/${answer.linksTo.section}${answer.linksTo.slug ? `/${answer.linksTo.slug}` : ''}`;
}

/** The element id of an answer's block: the fragment `llms-full.txt` links to. */
export const answerAnchor = (id: string): string => `answer-${id}`;

/** The answers shown on the page at `path` (its root-language path), in id order. */
export function answersForPath(catalog: Pick<AnswersCatalog, 'built'>, path: string): Answer[] {
  return catalog.built.filter((answer) => answerPagePath(answer) === path);
}

/** The newest review date among the answers a page shows, or null. */
export function newestReview(answers: readonly Answer[]): string | null {
  const dates = answers.map((answer) => answer.lastReviewed).filter((date): date is string => date !== null);
  return dates.length === 0 ? null : dates.reduce((a, b) => (a > b ? a : b));
}
