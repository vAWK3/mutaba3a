/**
 * ADR-510 (MUT-1494/1495): how long a statement read is kept. An unconfirmed read (and its file) goes after 7 days
 * (Basel 2026-11-29, ADR-362 D4). A CONFIRMED read has no expiry: its file, rows and summary stay until the person
 * deletes them. Kept apart from job.ts so the stores can use it without importing the OCR job.
 */
export const STATEMENT_RETENTION_MS = 7 * 24 * 60 * 60_000;

/** Where a statement's first-page thumbnail lives: beside its file (the same suffix as a receipt's, MUT-1332). */
export function statementThumbnailKey(storageKey: string): string {
  return `${storageKey}.thumb.webp`;
}
