import { describe, expect, it } from 'vitest';
import { countMonths, countStates, matchesStatus, type StatusRow } from '../document-states.js';

const NO_QUOTES = { open: 0, partly: 0, converted: 0, expired: 0, cancelled: 0 };

const row = (settlement: StatusRow['settlement'], delivery: StatusRow['delivery'] = 'NOT_SENT', overdue = false): StatusRow => ({ settlement, overdue, delivery });

describe('matchesStatus (MUT-1641, M3)', () => {
  it('unpaid holds open and partly paid, overdue or not', () => {
    expect(matchesStatus(row('OPEN'), { state: 'unpaid' })).toBe(true);
    expect(matchesStatus(row('PARTLY_PAID', 'NOT_SENT', true), { state: 'unpaid' })).toBe(true);
    expect(matchesStatus(row('PAID'), { state: 'unpaid' })).toBe(false);
  });
  it('overdue needs an unpaid row past its due date', () => {
    expect(matchesStatus(row('OPEN', 'NOT_SENT', true), { state: 'overdue' })).toBe(true);
    expect(matchesStatus(row('OPEN'), { state: 'overdue' })).toBe(false);
  });
  it('paid and cancelled are their own settlement', () => {
    expect(matchesStatus(row('PAID'), { state: 'paid' })).toBe(true);
    expect(matchesStatus(row('CANCELLED'), { state: 'cancelled' })).toBe(true);
    expect(matchesStatus(row('CANCELLED'), { state: 'paid' })).toBe(false);
  });
  it('a credit note (no settlement) shows only under no state', () => {
    for (const state of ['unpaid', 'overdue', 'paid', 'cancelled'] as const) expect(matchesStatus(row(null), { state })).toBe(false);
    expect(matchesStatus(row(null), {})).toBe(true);
  });
  it('notSent keeps NOT_SENT only (Sent and Shared went out) and combines with any state', () => {
    expect(matchesStatus(row('OPEN', 'NOT_SENT'), { state: 'unpaid', notSent: true })).toBe(true);
    expect(matchesStatus(row('OPEN', 'SENT'), { state: 'unpaid', notSent: true })).toBe(false);
    expect(matchesStatus(row('OPEN', 'SHARED'), { notSent: true })).toBe(false);
    expect(matchesStatus(row(null, 'NOT_SENT'), { notSent: true })).toBe(true);
  });
});

describe('countStates (MUT-1641, M3)', () => {
  const rows = [row('OPEN', 'NOT_SENT', true), row('PARTLY_PAID', 'SENT'), row('PAID', 'SHARED'), row('CANCELLED'), row(null)];

  it('counts each chip; unpaid includes partly paid; numbers only', () => {
    expect(countStates(rows, { withNotSent: true })).toEqual({ all: 5, unpaid: 2, overdue: 1, paid: 1, cancelled: 1, notSent: 3, quotes: NO_QUOTES });
  });
  it('with notSent on, every chip counts only the documents not sent', () => {
    expect(countStates(rows, { notSent: true, withNotSent: true })).toEqual({ all: 3, unpaid: 1, overdue: 1, paid: 0, cancelled: 1, notSent: 3, quotes: NO_QUOTES });
  });
  it('notSent is absent while sending is off, and the toggle is ignored', () => {
    expect(countStates(rows, { notSent: true, withNotSent: false })).toEqual({ all: 5, unpaid: 2, overdue: 1, paid: 1, cancelled: 1, notSent: null, quotes: NO_QUOTES });
  });
});

describe('countMonths (MUT-1700)', () => {
  it('groups document dates by month, newest first, and lists only months that have one', () => {
    expect(countMonths(['2026-11-22', '2025-12-31', '2026-11-01', '2026-01-05', '2026-11-30'])).toEqual([
      { month: '2026-11', count: 3 },
      { month: '2026-01', count: 1 },
      { month: '2025-12', count: 1 },
    ]);
    expect(countMonths([])).toEqual([]);
  });
});

describe('MUT-1975: quotes in the status rows', () => {
  it('a quote row has no settlement state; it counts under its own status and its filter keeps it', () => {
    const rows = [
      { settlement: 'OPEN' as const, overdue: false, delivery: 'NOT_SENT' as const },
      { settlement: null, overdue: false, delivery: 'NOT_SENT' as const, quoteStatus: 'OPEN' as const },
      { settlement: null, overdue: false, delivery: 'SENT' as const, quoteStatus: 'EXPIRED' as const },
      { settlement: null, overdue: false, delivery: 'NOT_SENT' as const, quoteStatus: 'CANCELLED' as const },
    ];
    expect(countStates(rows, { withNotSent: true })).toEqual({ all: 4, unpaid: 1, overdue: 0, paid: 0, cancelled: 0, notSent: 3, quotes: { open: 1, partly: 0, converted: 0, expired: 1, cancelled: 1 } });
    expect(rows.filter((r) => matchesStatus(r, { quoteState: 'expired' }))).toEqual([rows[2]]);
    expect(rows.filter((r) => matchesStatus(r, { quoteState: 'open', notSent: true }))).toEqual([rows[1]]);
  });
});
