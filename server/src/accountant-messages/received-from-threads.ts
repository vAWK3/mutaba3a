import type { LedgerStore, ReceivedAccountantMessage } from '../repositories/ports.js';
import type { ConversationMessageRow } from '../support/records.js';
import { visibilityUserOf, visibleProfileIds } from '../profile-visibility.js';
import { ownedOrganizationsOf } from '../support/threads.js';

/**
 * MUT-1711 (ADR-508 §3 step 6, AC9), MUT-1715 (S5a): the client's old routes (GET /v1/me/accountant-messages, GET …/{id},
 * POST …/{id}/read), /v1/me's `unreadAccountantMessages` and the moments' unread count answer from the threads only, in
 * the same shape, so the phone builds still installed (31 to 39) look as they do today. A message is the accountant's
 * message in an `accountant` thread of a profile the person owns; it is read when the person's read of that thread
 * reaches it. An id from an older mail or push (the owner's own per-owner row) opens the thread message it became,
 * through the owner's deliveries (`legacyMessageId`). The accountant's own tests are stored nowhere since MUT-1715.
 * Contract step (MUT-1997): the three routes go.
 */
export type ReaderStore = Pick<LedgerStore, 'support' | 'accountantMessages' | 'memberships' | 'organizations' | 'users'>;

function received(row: ConversationMessageRow, seenAt: Date | undefined, id = row.message.id): ReceivedAccountantMessage {
  return {
    id,
    accountantUserId: row.message.authorUserId,
    accountantName: row.message.authorName ?? '',
    organizationId: row.thread.organizationId,
    body: row.message.body,
    createdAt: row.message.createdAt,
    readAt: seenAt && seenAt.getTime() >= row.message.createdAt.getTime() ? seenAt : null,
  };
}

export async function listReceivedFromThreads(store: ReaderStore, input: { userId: string; limit: number; before: { createdAt: Date; id: string } | null }): Promise<ReceivedAccountantMessage[]> {
  // MUT-2122: the list leaves out a hidden Personal's messages; opening one by id (resolve) stays as it was.
  const owned = await visibleProfileIds(store, await visibilityUserOf(store, input.userId), await ownedOrganizationsOf(store, input.userId));
  const rows = await store.support.accountantMessagesOf({ organizationIds: owned, limit: input.limit, before: input.before });
  const reads = await store.support.readsOf(input.userId, [...new Set(rows.map((r) => r.thread.id))]);
  return rows.map((r) => received(r, reads.get(r.thread.id)));
}

/** One message by the id the client holds: a thread message's, or their own row's from before S5a (mapped to its thread message). */
async function resolve(store: ReaderStore, userId: string, id: string): Promise<{ row: ConversationMessageRow; seenAt: Date | undefined } | null> {
  const owned = new Set(await ownedOrganizationsOf(store, userId));
  const mine = (row: ConversationMessageRow | null) => (row && row.message.authorKind === 'accountant' && row.thread.kind === 'accountant' && owned.has(row.thread.organizationId) ? row : null);
  const row = mine(await store.support.getConversationMessage(id)) ?? (await (async () => {
    const mapped = await store.accountantMessages.threadMessageIdOf(userId, id);
    return mapped ? mine(await store.support.getConversationMessage(mapped)) : null;
  })());
  if (!row) return null;
  return { row, seenAt: (await store.support.readsOf(userId, [row.thread.id])).get(row.thread.id) };
}

export async function getReceivedFromThreads(store: ReaderStore, userId: string, id: string): Promise<ReceivedAccountantMessage | null> {
  const found = await resolve(store, userId, id);
  return found ? received(found.row, found.seenAt, id) : null;
}

/** Read: the thread up to that message (never a newer one). */
export async function markReadFromThreads(store: ReaderStore, input: { userId: string; id: string; at: Date }): Promise<boolean> {
  const found = await resolve(store, input.userId, input.id);
  if (!found) return false;
  await store.support.markRead({ threadId: found.row.thread.id, userId: input.userId, at: found.row.message.createdAt });
  return true;
}

/** The unread count /v1/me and the moments read: the accountants' messages after the person's reads, per profile. MUT-2122: a hidden Personal's are not counted. */
export async function unreadFromThreads(store: Pick<LedgerStore, 'support' | 'memberships' | 'organizations' | 'users'>, userId: string): Promise<{ total: number; byProfile: Array<{ profileId: string; count: number }> }> {
  const owned = await visibleProfileIds(store, await visibilityUserOf(store, userId), await ownedOrganizationsOf(store, userId));
  const byProfile = await store.support.unreadByProfile({ userId, organizationIds: owned, authorKinds: ['accountant'] });
  const rows = byProfile.map((r) => ({ profileId: r.organizationId, count: r.count }));
  return { total: rows.reduce((n, r) => n + r.count, 0), byProfile: rows };
}
