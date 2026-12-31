import type { BooksCheckResolutionUndo, ExpenseRecord, UpdateExpensePatch } from './ports.js';

/** MUT-2819: the values a patch replaces, as the Undo step stores them (money as decimal strings), used by both stores. */
export function beforeOf(expense: ExpenseRecord, patch: UpdateExpensePatch): Record<string, string | number | null> {
  const row = expense as unknown as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(patch).map((key) => {
      const value = row[key] ?? null;
      return [key, typeof value === 'bigint' ? value.toString() : (value as string | number | null)];
    }),
  );
}

export type ResolutionStep = { op: 'resolution' } & BooksCheckResolutionUndo;
