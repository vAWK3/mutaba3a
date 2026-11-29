import { api, type Currency } from '../api/client';
import type { FullStatement } from '../format/statementCsv';

/**
 * MUT-9: every line of one client's statement in one currency, for the CSV. Not `useCustomerStatement` (a paged,
 * cached, newest-first read for the screen): an export needs all pages, oldest first, once, and abortable. It calls the
 * same `api.customerStatement`, so signed out the local backend answers it the same way (ADR-217 D9).
 */

/** The endpoint's own maximum page. */
export const STATEMENT_EXPORT_PAGE = 500;
/** One file's ceiling per currency: the period pack's (`PERIOD_PACK_MAX_ROWS`). */
export const STATEMENT_EXPORT_MAX_LINES = 20_000;

/** More movements than one file takes: the person chooses a shorter period. */
export class StatementTooLargeError extends Error {
  constructor() {
    super(`A statement holds at most ${STATEMENT_EXPORT_MAX_LINES} movements per currency`);
    this.name = 'StatementTooLargeError';
  }
}

export async function fetchFullStatement(
  profileId: string,
  customerId: string,
  currency: Currency,
  range: { from?: string; to?: string },
  signal?: AbortSignal,
): Promise<FullStatement> {
  const lines: FullStatement['lines'] = [];
  let head: Omit<FullStatement, 'lines'> | undefined;
  let cursor: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await api.customerStatement(profileId, customerId, { currency, order: 'asc', limit: STATEMENT_EXPORT_PAGE, ...range, ...(cursor ? { cursor } : {}) }, signal);
    // The head (opening, totals, closing) is the whole period's and identical on every page (ADR-217 D4).
    const { lines: pageLines, nextCursor, ...rest } = page;
    head ??= rest;
    lines.push(...pageLines);
    if (lines.length > STATEMENT_EXPORT_MAX_LINES) throw new StatementTooLargeError();
    cursor = nextCursor ?? undefined;
  } while (cursor);
  return { ...head!, lines };
}
