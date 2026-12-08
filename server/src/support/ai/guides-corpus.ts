import type { UserLocale } from '../../repositories/ports.js';

/**
 * MUT-1244 (plan D16): the published help an AI draft may lean on, and the pick of the guides that fit a thread. Few
 * guides exist, so retrieval is a match, not a vector store: the guide the person had open (`context.guideId`) first,
 * then the guides whose words the thread shares (title, lead, steps, note, if-stuck), best overlap first.
 */
export interface SupportGuideText {
  ar: string;
  en: string;
  he?: string;
}

/** The fields of `src/content/guides/<id>.json` a draft reads (scenes and surfaces are the viewer's business). */
export interface SupportGuide {
  id: string;
  title: SupportGuideText;
  lead: SupportGuideText;
  steps: ReadonlyArray<{ text: SupportGuideText }>;
  note?: SupportGuideText;
  ifStuck?: SupportGuideText;
}

export const DRAFT_MAX_GUIDES = 3;
/** Words shorter than this carry no meaning for the match (و, في, to, the …). */
const MIN_WORD = 3;
/** A guide needs at least this many shared words to count as fitting. */
const MIN_OVERLAP = 2;

/** The guide's text in `locale`, Arabic or English when it has no Hebrew. */
export function textIn(text: SupportGuideText, locale: UserLocale): string {
  return (locale === 'he' ? text.he : locale === 'en' ? text.en : text.ar) ?? text.en;
}

/** The guide as one block of plain text in `locale`, for the prompt. */
export function guideBody(guide: SupportGuide, locale: UserLocale): string {
  const lines = [textIn(guide.title, locale), textIn(guide.lead, locale), ...guide.steps.map((s, i) => `${i + 1}. ${textIn(s.text, locale)}`)];
  if (guide.note) lines.push(textIn(guide.note, locale));
  if (guide.ifStuck) lines.push(textIn(guide.ifStuck, locale));
  return lines.join('\n');
}

/** Lower-case words (any script), Arabic letters folded (أ إ آ → ا, ة → ه, ى → ي) and diacritics dropped. */
export function wordsOf(text: string): Set<string> {
  const folded = text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
  return new Set(folded.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= MIN_WORD).map((w) => w.replace(/^ال(?=.{3,})/, '')));
}

function guideWords(guide: SupportGuide): Set<string> {
  const all: SupportGuideText[] = [guide.title, guide.lead, ...guide.steps.map((s) => s.text), ...(guide.note ? [guide.note] : []), ...(guide.ifStuck ? [guide.ifStuck] : [])];
  return wordsOf(all.flatMap((t) => [t.ar, t.en, t.he ?? '']).join(' '));
}

/** The guides that fit the thread, best first, at most DRAFT_MAX_GUIDES. */
export function pickGuides(guides: readonly SupportGuide[], input: { text: string; guideId?: string | undefined; route?: string | undefined }): SupportGuide[] {
  const asked = wordsOf(`${input.text} ${input.route ?? ''}`);
  const scored = guides.map((guide) => {
    const words = guideWords(guide);
    let overlap = 0;
    for (const w of asked) if (words.has(w)) overlap++;
    const opened = input.guideId === guide.id;
    return { guide, score: (opened ? 1000 : 0) + overlap, fits: opened || overlap >= MIN_OVERLAP };
  });
  return scored
    .filter((s) => s.fits)
    .sort((a, b) => b.score - a.score || a.guide.id.localeCompare(b.guide.id))
    .slice(0, DRAFT_MAX_GUIDES)
    .map((s) => s.guide);
}
