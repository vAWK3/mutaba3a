import { CATEGORY_GROUPS, resolveGroupAndIcon } from '../expenses/category-groups.js';
import { presetKeyForName } from '../expenses/presets.js';
import type { ExpenseCategoryRecord, UserLocale } from '../repositories/ports.js';

/**
 * MUT-1516 (ADR-743): the guided questions, as data. A question is a category ("About how much a month?") and its answer
 * is a monthly line on that category. A business's sets are its category groups (MUT-2136) and ask about its own live
 * categories, so the words are the ones it already uses; a personal profile's are the small list below, over the personal
 * presets. Income is one question: the budget compares it with everything received in the currency.
 */
export interface BudgetQuestion {
  key: string;
  direction: 'IN' | 'OUT';
  name: string;
  /** The category the answer lands on; null for income. */
  categoryId: string | null;
}

export interface BudgetQuestionSet {
  key: string;
  name: string;
  icon: string;
  questions: BudgetQuestion[];
}

type Names = Record<UserLocale, string>;

const PERSONAL_SETS: ReadonlyArray<{ key: string; icon: string; name: Names; presets: readonly string[] }> = [
  { key: 'home', icon: 'home', name: { en: 'Home and living', ar: 'السكن والبيت', he: 'בית ומגורים' }, presets: ['rent', 'groceries', 'communications_internet', 'supplies'] },
  { key: 'transport', icon: 'truck', name: { en: 'Transport', ar: 'المواصلات', he: 'תחבורה' }, presets: ['car', 'transportation'] },
  { key: 'family', icon: 'tag', name: { en: 'Family and leisure', ar: 'العائلة والترفيه', he: 'משפחה ופנאי' }, presets: ['health_insurance', 'shopping', 'leisure', 'gifts'] },
];

const INCOME_SET = { key: 'income', icon: 'received', name: { en: 'Expected income', ar: 'الدخل المتوقع', he: 'הכנסה צפויה' } as Names };
const INCOME_QUESTION: Names = { en: 'Monthly income', ar: 'الدخل الشهري', he: 'הכנסה חודשית' };

/** The sets that open first on a profile with little history: the costs nearly everyone has. */
export const OPEN_WHEN_THIN: ReadonlySet<string> = new Set(['workplace', 'workers', 'fees', 'home', 'income']);

/** `categories` as the person sees them (`displayCategoryNames`); archived ones ask nothing. A set with no question is left out. */
export function questionSetsFor(profile: { personal: boolean; categories: readonly ExpenseCategoryRecord[] }, lang: UserLocale): BudgetQuestionSet[] {
  const live = profile.categories.filter((c) => c.archivedAt === null);
  const question = (c: ExpenseCategoryRecord): BudgetQuestion => ({ key: c.id, direction: 'OUT', name: c.name, categoryId: c.id });
  const spending = profile.personal
    ? PERSONAL_SETS.map(({ key, icon, name, presets }) => ({ key, icon, name: name[lang], questions: presets.flatMap((p) => live.filter((c) => presetKeyForName(c.name) === p)).map(question) }))
    : CATEGORY_GROUPS.filter((g) => g.key !== 'other').map((g) => ({ key: g.key, icon: g.icon, name: g.name[lang], questions: live.filter((c) => resolveGroupAndIcon(c, lang).group.key === g.key).map(question) }));
  const income: BudgetQuestionSet = { key: INCOME_SET.key, icon: INCOME_SET.icon, name: INCOME_SET.name[lang], questions: [{ key: 'income', direction: 'IN', name: INCOME_QUESTION[lang], categoryId: null }] };
  return [...spending.filter((s) => s.questions.length > 0), income];
}

/** The presets the personal sets ask about (the data's own lint). */
export const PERSONAL_SET_KEYS: readonly string[] = PERSONAL_SETS.flatMap((s) => s.presets);
