import type { UserLocale } from '../../repositories/ports.js';
import type { TemplateVars } from '../ports.js';
import type { CustomerMailBody } from './layout.js';
import { categoryOptOut } from './opt-out.js';

/**
 * MUT-2259 (epic MUT-2250, ux.md §5 and §6): the reviewer's daily mail. The subject is the count only; the body lists
 * titles only (at most eight, then "+ n"), never an item's text; one button opens the first open item. The copy deck's
 * words (approved by Basel 2026-12-23, Hebrew as drafted). The footer is the accountant-notices way out.
 */
/** Arabic counted noun: 1 سؤال، 2 سؤالان، 3–10 أسئلة، 11+ سؤالًا (the deck's plural template). */
function arQuestions(n: number): string {
  if (n === 1) return 'سؤال';
  if (n === 2) return 'سؤالان';
  if (n >= 3 && n <= 10) return 'أسئلة';
  return 'سؤالًا';
}

const WORDS: Record<UserLocale, { subject: (n: number) => string; questions: (n: number) => string; headline: string; more: (n: number) => string; open: string }> = {
  ar: { subject: (n) => `${n} للمراجعة من متابعة`, questions: (n) => n === 1 ? 'سؤال واحد من متابعة' : n === 2 ? 'سؤالان من متابعة' : `${n} ${arQuestions(n)} من متابعة`, headline: 'المراجعات', more: (n) => `+ ${n}`, open: 'افتح' },
  en: { subject: (n) => `${n} to review from MTB3A`, questions: (n) => `${n} ${n === 1 ? 'question' : 'questions'} from MTB3A`, headline: 'Reviews', more: (n) => `+ ${n}`, open: 'Open' },
  he: { subject: (n) => `${n} לבדיקה מ-MTB3A`, questions: (n) => `${n} ${n === 1 ? 'שאלה' : 'שאלות'} מ-MTB3A`, headline: 'בדיקות', more: (n) => `+ ${n}`, open: 'פתיחה' },
};

export function reviewOpenBody(v: TemplateVars['review-open'], locale: UserLocale): CustomerMailBody {
  const w = WORDS[locale];
  const lines: string[][] = v.titles.map((t) => [t]);
  if (v.more > 0) lines.push([w.more(v.more)]);
  return {
    subject: v.allQuestions ? w.questions(v.count) : w.subject(v.count),
    preheader: v.titles[0] ?? w.headline,
    headline: w.headline,
    intro: lines,
    action: { label: w.open, href: v.link },
    optOut: categoryOptOut(locale, v.offLink),
  };
}
