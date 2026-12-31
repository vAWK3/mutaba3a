import type { BooksMonth, BooksMonths } from '../../../data/booksMonths';

/** MUT-2817: GET /v1/books/months as the server answers it. */
export function booksMonth(
  month: string,
  { review = 0, statements = 0, needsReceipt = 0, booksCheck = 0, close, current = false, closed = false, closable = false, missingStatements = [] }: Partial<BooksMonth['steps']> & Partial<Pick<BooksMonth, 'current' | 'closed' | 'closable' | 'missingStatements'>> = {},
): BooksMonth {
  return {
    month,
    current,
    closed,
    closable,
    steps: { review, statements, needsReceipt, booksCheck, close: close === undefined ? (closed ? 'CLOSED' : 'OPEN') : close },
    left: (review ?? 0) + (statements ?? 0) + (needsReceipt ?? 0) + (booksCheck ?? 0),
    missingStatements,
  };
}

export function booksMonthsOf(months: BooksMonth[], over: Partial<BooksMonths> = {}): BooksMonths {
  return { year: Number(months[0]?.month.slice(0, 4) ?? 2026), closedThrough: null, check: { lastRunAt: '2026-12-20T08:00:00.000Z', changed: false }, months, undated: { review: 0, statements: 0, booksCheck: 0 }, otherYears: 0, ...over };
}
