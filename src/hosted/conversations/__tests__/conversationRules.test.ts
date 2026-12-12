import { describe, expect, it } from 'vitest';
import { doorTarget, inboxCounts, matchesInboxFilter } from '../conversationRules';
import type { InboxItem } from '../conversationsApi';

const item = (over: Partial<InboxItem>): InboxItem => ({ id: 'a', profileId: 'p', profileName: 'P', lastMessageAt: '2026-12-11T10:00:00.000Z', unread: false, lastFrom: 'client', ...over });

describe('conversation rules (MUT-1712)', () => {
  it('filters: unread by the dot, waiting on client when the accountant wrote last', () => {
    const rows = [item({ id: '1', unread: true }), item({ id: '2', lastFrom: 'accountant' }), item({ id: '3' })];
    expect(rows.filter((r) => matchesInboxFilter(r, 'all'))).toHaveLength(3);
    expect(rows.filter((r) => matchesInboxFilter(r, 'unread')).map((r) => r.id)).toEqual(['1']);
    expect(rows.filter((r) => matchesInboxFilter(r, 'waiting')).map((r) => r.id)).toEqual(['2']);
    expect(inboxCounts(rows)).toEqual({ all: 3, unread: 1, waiting: 1 });
  });

  it('the door: nothing, straight to the one conversation, or the list from two accountants', () => {
    expect(doorTarget([])).toEqual({ kind: 'none' });
    expect(doorTarget([{ id: 't1' }])).toEqual({ kind: 'thread', id: 't1' });
    expect(doorTarget([{ id: 't1' }, { id: 't2' }])).toEqual({ kind: 'list' });
  });

  it('MUT-1732: an active accountant with no conversation yet opens the door; one starts it, more go to the list', () => {
    expect(doorTarget([], [{ grantId: 'g1' }])).toEqual({ kind: 'start', grantId: 'g1' });
    expect(doorTarget([{ id: 't1' }], [{ grantId: 'g2' }])).toEqual({ kind: 'list' });
    expect(doorTarget([], [{ grantId: 'g1' }, { grantId: 'g2' }])).toEqual({ kind: 'list' });
    expect(doorTarget([{ id: 't1' }], [])).toEqual({ kind: 'thread', id: 't1' });
  });
});
