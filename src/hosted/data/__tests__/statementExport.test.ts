import { afterEach, describe, expect, it, vi } from 'vitest';
import { ok, stubApi } from '../../__tests__/harness';
import { fetchFullStatement, StatementTooLargeError, STATEMENT_EXPORT_MAX_LINES } from '../statementExport';

/** MUT-9: every page of one currency, ascending, one-shot, abortable, capped. */
const P = 'p1111111-1111-4111-8111-111111111111';
const C = 'c1111111-1111-4111-8111-111111111111';
const ROUTE = `GET /v1/customers/${C}/statement`;
const ln = (id: string) => ({ id, kind: 'CHARGE', date: '2026-10-01', debit: '1.00', credit: '0.00', runningBalance: '1.00', documents: [], due: null, number: null, projectId: null });
const page = (lines: unknown[], nextCursor: string | null, o: Record<string, unknown> = {}) => ({
  customerId: C, currency: 'ILS', projectId: null, from: '2026-10-01', to: '2026-11-29', asOf: '2026-11-29', openingBalance: '0.00', totals: { debit: '3.00', credit: '0.00' }, closingBalance: '3.00', lines, nextCursor, ...o,
});

afterEach(() => vi.unstubAllGlobals());

describe('fetchFullStatement (MUT-9)', () => {
  it('follows the cursor chain, ascending, 500 a page, with the period range, and joins the pages', async () => {
    const api = stubApi({
      [ROUTE]: (r) => {
        const cursor = r.url.searchParams.get('cursor');
        if (!cursor) return ok(page([ln('1'), ln('2')], 'c2'));
        if (cursor === 'c2') return ok(page([ln('3')], 'c3'));
        return ok(page([ln('4')], null));
      },
    });
    const full = await fetchFullStatement(P, C, 'ILS', { from: '2026-10-01', to: '2026-11-29' });
    expect(full.lines.map((l) => l.id)).toEqual(['1', '2', '3', '4']);
    expect(full.closingBalance).toBe('3.00');
    expect(full.totals).toEqual({ debit: '3.00', credit: '0.00' });
    const asks = api.calls.map((c) => c.url.searchParams);
    expect(asks).toHaveLength(3);
    expect(asks[0]!.get('order')).toBe('asc');
    expect(asks[0]!.get('limit')).toBe('500');
    expect(asks[0]!.get('currency')).toBe('ILS');
    expect(asks[0]!.get('from')).toBe('2026-10-01');
    expect(asks[0]!.get('to')).toBe('2026-11-29');
    expect(asks.map((a) => a.get('cursor'))).toEqual([null, 'c2', 'c3']);
  });

  it('an unbounded period sends neither date', async () => {
    const api = stubApi({ [ROUTE]: () => ok(page([], null, { from: null, to: null })) });
    await fetchFullStatement(P, C, 'ILS', {});
    expect(api.calls[0]!.url.searchParams.has('from')).toBe(false);
    expect(api.calls[0]!.url.searchParams.has('to')).toBe(false);
  });

  it('an empty range is a statement with no lines, not an error', async () => {
    stubApi({ [ROUTE]: () => ok(page([], null, { totals: { debit: '0.00', credit: '0.00' }, closingBalance: '0.00' })) });
    const full = await fetchFullStatement(P, C, 'ILS', {});
    expect(full.lines).toEqual([]);
  });

  it('refuses past the line ceiling with a typed error', async () => {
    const big = Array.from({ length: 500 }, (_, i) => ln(String(i)));
    let n = 0;
    stubApi({ [ROUTE]: () => ok(page(big, `c${(n += 1)}`)) });
    await expect(fetchFullStatement(P, C, 'ILS', {})).rejects.toBeInstanceOf(StatementTooLargeError);
    expect(n).toBeLessThanOrEqual(STATEMENT_EXPORT_MAX_LINES / 500 + 1);
  });

  it('stops when the signal aborts and asks for no further page', async () => {
    const controller = new AbortController();
    const api = stubApi({
      [ROUTE]: () => {
        controller.abort();
        return ok(page([ln('1')], 'next'));
      },
    });
    await expect(fetchFullStatement(P, C, 'ILS', {}, controller.signal)).rejects.toThrow();
    expect(api.calls).toHaveLength(1);
  });
});
