import type { StatementListItem } from '../../api/client';

/**
 * MUT-1496 (epic MUT-1493): what the Statements list shows for one statement, apart from React. A confirmed statement
 * shows no status at all; only a read in progress, a failed one or one with rows to decide gets a mark (Basel, 2026-12-11).
 */

export type StatementAttention = 'reading' | 'failed' | 'review';

export function attentionOf(item: StatementListItem): StatementAttention | null {
  if (item.status === 'PENDING') return 'reading';
  if (item.status === 'FAILED') return 'failed';
  if (item.status === 'CONFIRMED') return null;
  return (item.rows ?? 0) > 0 ? 'review' : null;
}

/** The day the statement is dated; a read that found none falls back to the day it was uploaded. */
export function issuedOf(item: StatementListItem): string {
  return item.statementDate ?? item.createdAt.slice(0, 10);
}

export type StatementView = 'table' | 'grid';
const VIEW_KEY = 'mtb3a.statements.view';

/** The view this device last used (a convenience only: storage may be missing or throw). */
export function readStatementView(): StatementView {
  try {
    return window.localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'table';
  } catch {
    return 'table';
  }
}

export function writeStatementView(view: StatementView): void {
  try {
    window.localStorage.setItem(VIEW_KEY, view);
  } catch {
    /* a device without storage keeps the choice for this visit only */
  }
}
