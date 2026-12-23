import { answersCatalog, type AnswersCatalog } from './catalog.ts';

export { answerAnchor, answerPagePath, answersForPath, newestReview, todayIso } from './catalog.ts';
export type { AnswersCatalog } from './catalog.ts';
export type { Answer } from './answerSchema.ts';

/**
 * MUT-2254: the answers bank as the website's pages read it. Every `*.json` here is bundled eagerly (the pages that
 * show answers need no request of their own) and passed through the same `answersCatalog` the Vite config and the
 * prerender use. Imported by the lazy site pages only, never by `main.tsx`.
 */
const files = import.meta.glob('./*.json', { eager: true, import: 'default' });

export const ANSWERS: AnswersCatalog = answersCatalog({
  files: Object.entries(files).map(([path, json]) => ({ name: path.slice(path.lastIndexOf('/') + 1), json })),
});
