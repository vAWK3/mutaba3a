import { describe, expect, it } from 'vitest';
import { allocateLumpSum, isFutureEntry, orderForSettle, rowOutcome, type SettleCandidate } from '../lumpSumAllocation';

/**
 * MUT-1025: the golden table for the lump-sum split. MUT-411's Dart test copies these cases one for one, so the
 * portal and the phone split a payment the same way.
 */

const TODAY = '2026-12-02';
const entry = (id: string, outstandingMinor: number, dueDate: string, extra: Partial<SettleCandidate> = {}): SettleCandidate => ({
  id,
  outstandingMinor,
  paidMinor: 0,
  creditedMinor: 0,
  dueDate,
  postingDate: dueDate,
  ...extra,
});

describe('allocateLumpSum (golden table)', () => {
  const a = entry('a', 300_000, '2026-09-30');
  const b = entry('b', 200_000, '2026-10-31');
  const c = entry('c', 300_000, '2026-11-30');

  it('exact: the amount pays every selected row in full', () => {
    expect(allocateLumpSum(800_000, [a, b, c])).toEqual({
      allocations: [
        { receivableId: 'a', amountMinor: 300_000 },
        { receivableId: 'b', amountMinor: 200_000 },
        { receivableId: 'c', amountMinor: 300_000 },
      ],
      settledIds: ['a', 'b', 'c'],
      partialId: null,
      futurePartialId: null,
      excessMinor: 0,
      leftoverMinor: 0,
    });
  });

  it('partial last: ₪7,400 pays two and part of the third', () => {
    const result = allocateLumpSum(740_000, [a, b, c]);
    expect(result.allocations).toEqual([
      { receivableId: 'a', amountMinor: 300_000 },
      { receivableId: 'b', amountMinor: 200_000 },
      { receivableId: 'c', amountMinor: 240_000 },
    ]);
    expect(result.settledIds).toEqual(['a', 'b']);
    expect(result.partialId).toBe('c');
    expect(result.excessMinor).toBe(0);
  });

  it('excess: more than the selected rows owe is reported, not allocated', () => {
    const result = allocateLumpSum(860_000, [a, b, c]);
    expect(result.settledIds).toEqual(['a', 'b', 'c']);
    expect(result.excessMinor).toBe(60_000);
    expect(result.leftoverMinor).toBe(0);
  });

  it('an unselected middle row is skipped: the amount goes to the next selected one', () => {
    const result = allocateLumpSum(400_000, [a, c]);
    expect(result.allocations).toEqual([
      { receivableId: 'a', amountMinor: 300_000 },
      { receivableId: 'c', amountMinor: 100_000 },
    ]);
    expect(result.partialId).toBe('c');
  });

  it('rows the amount does not reach get no allocation (a zero never leaves the drawer)', () => {
    const result = allocateLumpSum(100_000, [a, b, c]);
    expect(result.allocations).toEqual([{ receivableId: 'a', amountMinor: 100_000 }]);
    expect(result.settledIds).toEqual([]);
    expect(result.partialId).toBe('a');
  });

  it('future partly reached: the partial row is reported as future', () => {
    const f = entry('f', 300_000, '2027-01-31');
    const result = allocateLumpSum(400_000, [a, f], { futureIds: new Set(['f']) });
    expect(result.partialId).toBe('f');
    expect(result.futurePartialId).toBe('f');
  });

  it('remainder allowed (apply, MUT-412): the rest stays unapplied, nothing blocks', () => {
    const result = allocateLumpSum(50_000 + 300_000, [a], { allowRemainder: true });
    expect(result.settledIds).toEqual(['a']);
    expect(result.excessMinor).toBe(0);
    expect(result.leftoverMinor).toBe(50_000);
  });

  it('remainder blocked (lump sum): the same figures are excess', () => {
    const result = allocateLumpSum(350_000, [a]);
    expect(result.excessMinor).toBe(50_000);
    expect(result.leftoverMinor).toBe(0);
  });

  it('single entry', () => {
    expect(allocateLumpSum(300_000, [a]).settledIds).toEqual(['a']);
  });

  it('zero or nothing selected allocates nothing', () => {
    expect(allocateLumpSum(0, [a, b]).allocations).toEqual([]);
    expect(allocateLumpSum(500, []).excessMinor).toBe(500);
  });
});

describe('orderForSettle', () => {
  it('lists entries that count today oldest first by due date, then posting date, then id', () => {
    const rows = [
      entry('z', 100, '2026-11-01'),
      entry('y', 100, '2026-10-01', { postingDate: '2026-09-20' }),
      entry('x', 100, '2026-10-01', { postingDate: '2026-09-10' }),
      entry('w', 100, '2026-10-01', { postingDate: '2026-09-10' }),
    ];
    expect(orderForSettle(rows, TODAY).map((o) => o.entry.id)).toEqual(['w', 'x', 'y', 'z']);
  });

  it('puts future-dated entries last, marked future (unselected by default)', () => {
    const rows = [entry('f', 100, '2027-01-01'), entry('d', 100, '2026-12-01')];
    expect(orderForSettle(rows, TODAY).map((o) => [o.entry.id, o.future])).toEqual([
      ['d', false],
      ['f', true],
    ]);
  });

  it('a future-dated entry already part paid counts today', () => {
    const partPaid = entry('p', 100, '2027-01-01', { paidMinor: 50 });
    expect(isFutureEntry(partPaid, TODAY)).toBe(false);
    expect(orderForSettle([partPaid], TODAY)[0]!.future).toBe(false);
  });

  it('drops rows that owe nothing', () => {
    expect(orderForSettle([entry('n', 0, '2026-10-01')], TODAY)).toEqual([]);
  });
});

describe('rowOutcome', () => {
  const a = entry('a', 300_000, '2026-09-30');
  const c = entry('c', 300_000, '2026-11-30');
  const f = entry('f', 300_000, '2027-01-31');

  it('says paid in full, partial with what is left, not reached, or skipped', () => {
    const alloc = allocateLumpSum(400_000, [a, c]);
    expect(rowOutcome(a, true, alloc)).toEqual({ kind: 'full' });
    expect(rowOutcome(c, true, alloc)).toEqual({ kind: 'partial', nowMinor: 100_000, leftMinor: 200_000 });
    expect(rowOutcome(c, true, allocateLumpSum(300_000, [a, c]))).toEqual({ kind: 'notReached' });
    expect(rowOutcome(c, false, alloc)).toEqual({ kind: 'skipped' });
  });

  it('a future row partly reached says what counts as owed from today', () => {
    const alloc = allocateLumpSum(400_000, [a, f], { futureIds: new Set(['f']) });
    expect(rowOutcome(f, true, alloc)).toEqual({ kind: 'futurePartial', nowMinor: 100_000, restMinor: 200_000 });
  });
});
