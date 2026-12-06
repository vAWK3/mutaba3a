import { expense, receipt, sha } from './build.js';

/**
 * MUT-1306 (ADR-432 Amendment 2): matches that are sure although a vendor is unknown. Profile A's real books had these
 * shapes: OCR read no vendor, or the hand-typed expense has none. One open expense of the same amount and currency on the
 * same or an adjacent day, and nothing else in the window, is EXACT.
 */

/** The receipt names no vendor; the expense does. Same day. */
export const BLANK_READ_VENDOR = {
  receipt: receipt({ id: 'x-blank-r', date: '2026-11-16', totalMinor: 7700n, currency: 'ILS' }),
  expense: expense({ id: 'x-blank-e', occurredOn: '2026-11-16', amountMinor: 7700n, vendor: 'Fuel Stop' }),
};

/** The receipt names its vendor; the expense was typed with none. Same day. */
export const EXPENSE_WITHOUT_VENDOR = {
  receipt: receipt({ id: 'x-novendor-r', date: '2026-11-20', totalMinor: 23900n, currency: 'ILS', vendorName: 'Hardware Hub' }),
  expense: expense({ id: 'x-novendor-e', occurredOn: '2026-11-20', amountMinor: 23900n }),
};

/** Neither side names a vendor; the expense is typed the next day. */
export const NEXT_DAY = {
  receipt: receipt({ id: 'x-next-r', date: '2026-11-22', totalMinor: 990n, currency: 'ILS' }),
  expense: expense({ id: 'x-next-e', occurredOn: '2026-11-23', amountMinor: 990n }),
};

/** Neither side names a vendor; paid the day before the printed date. */
export const DAY_BEFORE = {
  receipt: receipt({ id: 'x-before-r', date: '2026-11-24', totalMinor: 15000n, currency: 'USD' }),
  expense: expense({ id: 'x-before-e', occurredOn: '2026-11-23', amountMinor: 15000n, currency: 'USD' }),
};

/**
 * MUT-1306 (Basel, comment 15829): one statement PDF filed on purpose onto each payment it covers. Not a copy.
 */
export const STATEMENT = [0, 1, 2].map((i) =>
  receipt({ id: `x-stmt-${i}`, filingStatus: 'FILED', expenseId: `x-stmt-e${i}`, contentSha256: sha('statement'), receivedOn: '2026-11-06', createdAt: `2026-11-06T10:0${i}:00.000Z` }),
);
