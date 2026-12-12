import type { StatusLine } from '../pages/views/issuedStatus';

/** Arabic counts days in four forms (1, 2, 3-10, 11+); English and Hebrew use one and many. */
function overdueKey(language: string, days: number): string {
  if (days === 1) return 'overdueOne';
  if (language === 'ar' && days === 2) return 'overdueTwo';
  if (language === 'ar' && days >= 3 && days <= 10) return 'overdueFew';
  return 'overdueMany';
}

/** The state chip's words: "Overdue · 19 days" counts days in the language's forms. */
export function stateLabel(t: (key: string, vars?: Record<string, string>) => string, language: string, chip: StatusLine['chip']): string {
  return chip.key === 'OVERDUE' ? t(`hosted.issue.state.${overdueKey(language, chip.days ?? 1)}`, { days: String(chip.days) }) : t(`hosted.issue.state.${chip.key}`);
}

