import { describe, expect, it } from 'vitest';
import { mergeRecentDocuments } from '../homeRecent';

const issued = (n: number, issuedOn: string) => ({
  id: `i${n}`,
  kind: 'TAX_INVOICE' as const,
  number: `${n}`,
  customerName: null,
  issuedOn,
  problem: null,
});
const received = (n: number, receivedOn: string) => ({
  id: `r${n}`,
  kind: 'BILL' as const,
  party: 'Supplier',
  receivedOn,
});

describe('mergeRecentDocuments (MUT-2145)', () => {
  it('merges both lists by day, newest first, and keeps five', () => {
    const rows = mergeRecentDocuments([issued(1, '2026-12-10'), issued(2, '2026-12-08'), issued(3, '2026-12-01')], [received(1, '2026-12-09'), received(2, '2026-12-05'), received(3, '2026-11-20')]);
    expect(rows.map((r) => r.id)).toEqual(['i1', 'r1', 'i2', 'r2', 'i3']);
    expect(rows.map((r) => r.direction)).toEqual(['issued', 'received', 'issued', 'received', 'issued']);
  });

  it('puts an issued document before a received one on the same day, and keeps the server order within a kind', () => {
    const rows = mergeRecentDocuments([issued(1, '2026-12-10'), issued(2, '2026-12-10')], [received(1, '2026-12-10'), received(2, '2026-12-10')]);
    expect(rows.map((r) => r.id)).toEqual(['i1', 'i2', 'r1', 'r2']);
  });

  it('works with only one list, or none', () => {
    expect(mergeRecentDocuments([], [received(1, '2026-12-01')]).map((r) => r.id)).toEqual(['r1']);
    expect(mergeRecentDocuments([issued(1, '2026-12-01')], []).map((r) => r.id)).toEqual(['i1']);
    expect(mergeRecentDocuments([], [])).toEqual([]);
  });

  it('never carries more than the limit', () => {
    const many = Array.from({ length: 5 }, (_, i) => issued(i, `2026-12-0${i + 1}`));
    expect(
      mergeRecentDocuments(
        many,
        many.map((m, i) => received(i, m.issuedOn)),
      ),
    ).toHaveLength(5);
  });
});
