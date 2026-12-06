/**
 * MUT-1297 (ADR-458 decision 6): a read document number as `income_invoices.readNumber` stores it, so the same number
 * read twice is found by one indexed lookup: trimmed, upper-cased, inner spaces removed; null when empty or longer than
 * the column (64).
 */
export const READ_NUMBER_MAX = 64;

export function normalizeNumber(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const n = value.replace(/\s+/g, '').toUpperCase();
  return n === '' || n.length > READ_NUMBER_MAX ? null : n;
}
