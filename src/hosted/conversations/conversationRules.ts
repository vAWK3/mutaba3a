import type { InboxItem } from './conversationsApi';

/** MUT-1712: the accountant's Conversations filters. «Waiting on client» is derived: the last message is the accountant's. Pure. */
export const INBOX_FILTERS = ['all', 'unread', 'waiting'] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number];

export function matchesInboxFilter(item: InboxItem, filter: InboxFilter): boolean {
  if (filter === 'unread') return item.unread;
  if (filter === 'waiting') return item.lastFrom === 'accountant';
  return true;
}

export function inboxCounts(items: readonly InboxItem[]): Record<InboxFilter, number> {
  return { all: items.length, unread: items.filter((i) => i.unread).length, waiting: items.filter((i) => i.lastFrom === 'accountant').length };
}

/** The client door's target for a profile's conversations: nothing, straight to the one, or the list (2+ accountants). */
export type DoorTarget = { kind: 'none' } | { kind: 'thread'; id: string } | { kind: 'list' };

export function doorTarget(threads: readonly { id: string }[]): DoorTarget {
  if (threads.length === 0) return { kind: 'none' };
  if (threads.length === 1) return { kind: 'thread', id: threads[0]!.id };
  return { kind: 'list' };
}
