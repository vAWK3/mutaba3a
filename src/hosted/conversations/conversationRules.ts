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

/**
 * The client door's target for a profile: nothing, straight to the one conversation, start the one there could be
 * (MUT-1732: an ACTIVE accountant with no conversation yet), or the list (two or more of either).
 */
export type DoorTarget = { kind: 'none' } | { kind: 'thread'; id: string } | { kind: 'start'; grantId: string } | { kind: 'list' };

export function doorTarget(threads: readonly { id: string }[], startable: readonly { grantId: string }[] = []): DoorTarget {
  if (threads.length + startable.length === 0) return { kind: 'none' };
  if (threads.length + startable.length > 1) return { kind: 'list' };
  if (threads.length === 1) return { kind: 'thread', id: threads[0]!.id };
  return { kind: 'start', grantId: startable[0]!.grantId };
}

/** MUT-2617: the top bar's Conversation is for a business's owners. */
export const hasTopBarConversation = (profile: { owned?: boolean; type?: string | null; isPersonalDefault?: boolean }): boolean => profile.owned === true && profile.type === 'BUSINESS' && !profile.isPersonalDefault;
