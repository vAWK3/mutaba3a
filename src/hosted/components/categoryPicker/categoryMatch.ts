import type { ExpenseCategory } from '../../api/client';

/** MUT-2138: a name as the picker compares it: case, accents, Arabic marks and Hebrew points ignored. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-֑ͯ-ׇً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every name a category answers to: the one shown and its other-language names (a seeded category). */
export const namesOf = (c: Pick<ExpenseCategory, 'name' | 'otherNames'>): string[] => [c.name, ...(c.otherNames ?? [])];

/** The categories whose name, in any language, contains the typed text. Empty text keeps all. Order kept. */
export function filterCategories<T extends Pick<ExpenseCategory, 'name' | 'otherNames'>>(categories: readonly T[], typed: string): T[] {
  const q = normalizeName(typed);
  if (!q) return [...categories];
  return categories.filter((c) => namesOf(c).some((n) => normalizeName(n).includes(q)));
}

/** The category the typed text names exactly, in any language: New category isn't offered next to it. */
export function exactCategory<T extends Pick<ExpenseCategory, 'name' | 'otherNames'>>(categories: readonly T[], typed: string): T | undefined {
  const q = normalizeName(typed);
  return q ? categories.find((c) => namesOf(c).some((n) => normalizeName(n) === q)) : undefined;
}

export interface CategoryGroupSection<T> {
  key: string;
  name: string;
  icon: string;
  order: number;
  items: T[];
}

/** The categories under their group headers, in the server's group order; rows keep the order they came in. */
export function groupCategories<T extends Pick<ExpenseCategory, 'group' | 'icon'>>(categories: readonly T[]): CategoryGroupSection<T>[] {
  const sections = new Map<string, CategoryGroupSection<T>>();
  for (const c of categories) {
    const section = sections.get(c.group.key) ?? { key: c.group.key, name: c.group.name, icon: c.icon, order: c.group.order, items: [] };
    section.items.push(c);
    sections.set(c.group.key, section);
  }
  return [...sections.values()].sort((a, b) => a.order - b.order);
}
