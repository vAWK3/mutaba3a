import synonymFile from './header-synonyms.json' with { type: 'json' };
import { fieldsOf, type ImportField, type ImportKind, type ImportMapping } from './types.js';

/**
 * MUT-2009: which column is which field. A header is compared by its letters and digits alone (case, niqqud, dots, dashes,
 * quotes and spaces dropped), so "ע.מ / ח.פ", "ע״מ" and "עמ" meet. Synonyms are data (`header-synonyms.json`, ar/he/en).
 */
const SYNONYMS = synonymFile as unknown as Record<string, readonly string[]>;
const MARKS = /[ؐ-ًؚ-ٰٟ֑-ׇـ]/g;

export function headerKey(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

const KEYS: Record<string, Set<string>> = Object.fromEntries(Object.entries(SYNONYMS).map(([field, list]) => [field, new Set(list.map(headerKey).filter((k) => k !== ''))]));

/** The field a header names for this kind of import, or null. */
export function suggestField(header: string, kind: ImportKind): ImportField | null {
  const key = headerKey(header);
  if (key === '') return null;
  // A supplier's tax number is its registration number; a customer's `taxId`.
  for (const field of fieldsOf(kind)) if (KEYS[field]?.has(key)) return field;
  return null;
}

export interface ColumnSuggestion {
  index: number;
  header: string;
  sample: string[];
  suggested: ImportField | null;
}

/** One suggestion per column, each field to at most one column (the leftmost wins). */
export function suggestColumns(header: readonly string[], rows: readonly (readonly string[])[], kind: ImportKind): ColumnSuggestion[] {
  const taken = new Set<ImportField>();
  return header.map((text, index) => {
    const found = suggestField(text, kind);
    const suggested = found && !taken.has(found) ? found : null;
    if (suggested) taken.add(suggested);
    const sample = rows
      .map((r) => r[index] ?? '')
      .filter((v) => v.trim() !== '')
      .slice(0, 3);
    return { index, header: text, sample, suggested };
  });
}

/** The mapping the suggestions amount to. */
export function mappingOf(columns: readonly ColumnSuggestion[]): ImportMapping {
  const mapping: ImportMapping = {};
  for (const c of columns) if (c.suggested) mapping[c.suggested] = c.index;
  return mapping;
}
