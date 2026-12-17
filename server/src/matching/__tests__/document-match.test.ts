import { describe, expect, it } from 'vitest';
import { matchedBy, rankMatches, sameNumber, sameParty, type MatchSide } from '../document-match.js';

const side = (over: Partial<MatchSide> = {}): MatchSide => ({ party: 'Ramallah Print House', number: null, amountMinor: null, currency: 'ILS', date: '2026-11-20', ...over });

describe('document matcher (MUT-2175)', () => {
  it('numbers compare by digits, leading zeros ignored, never on empty', () => {
    expect(sameNumber('INV-0012345', '12345')).toBe(true);
    expect(sameNumber('', '')).toBe(false);
    expect(sameNumber(null, '7')).toBe(false);
  });

  it('parties compare folded and never when empty', () => {
    expect(sameParty(' ramallah  PRINT house ', 'Ramallah Print House')).toBe(true);
    expect(sameParty('', '')).toBe(false);
  });

  it('number first (parties agreeing, or one unnamed), then party and amount, then recent', () => {
    expect(matchedBy(side({ number: '12345' }), side({ number: 'INV-12345' }), 14)).toBe('number');
    expect(matchedBy(side({ number: '12345' }), side({ number: '12345', party: null }), 14)).toBe('number');
    expect(matchedBy(side({ number: '12345' }), side({ number: '12345', party: 'Other Ltd' }), 14)).toBeNull();
    expect(matchedBy(side({ amountMinor: 117000n }), side({ amountMinor: 117000n, date: '2026-01-01' }), 14)).toBe('party_amount');
    expect(matchedBy(side({ amountMinor: 117000n, currency: 'ILS' }), side({ amountMinor: 117000n, currency: 'USD', date: '2026-11-25' }), 14)).toBe('recent');
    expect(matchedBy(side(), side({ date: '2026-11-30' }), 14)).toBe('recent');
    expect(matchedBy(side(), side({ date: '2026-12-10' }), 14)).toBeNull();
    expect(matchedBy(side(), side({ party: 'Other Ltd' }), 14)).toBeNull();
  });

  it('ranks by tier, then nearest in time, then id; at most the limit', () => {
    const items = [
      { id: 'c', ...side({ date: '2026-11-24' }) },
      { id: 'b', ...side({ date: '2026-11-22' }) },
      { id: 'a', ...side({ number: '9', date: '2026-11-01' }) },
      { id: 'z', ...side({ party: 'Other Ltd' }) },
    ];
    const ranked = rankMatches(side({ number: '9' }), items, (i) => i, 14);
    expect(ranked.map((r) => [r.item.id, r.matchedBy])).toEqual([['a', 'number'], ['b', 'recent'], ['c', 'recent']]);
    expect(rankMatches(side(), items, (i) => i, 14, 1)).toHaveLength(1);
  });
});
