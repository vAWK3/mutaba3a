import type { LedgerStore, ReceivedAccountantMessage } from '../repositories/ports.js';
import type { ConversationMessageRow } from '../support/records.js';
import { ownedOrganizationsOf } from '../support/threads.js';

/**
 * MUT-1711 (ADR-508 §3 step 6, AC9): while ACCOUNTANT_THREADS is on, the client's old routes (GET /v1/me/accountant-messages,
 * GET …/{id}, POST …/{id}/read, and /v1/me's `unreadAccountantMessages`) answer from the threads, in the same shape, so
 * the phone builds already installed look exactly as they do today. A message is the accountant's message in an
 * `accountant` thread of a profile the person owns; it is read when the person's read of that thread reaches it. The
 * accountant's own tests (no send, read by themself) stay on their rows, as before. An id from an older mail or push (an
 * owner's own row that became its send's thread message) still opens it.
 * Contract step (MUT-1715): these routes go.
 */
export type ReaderStore = Pick<LedgerStore, 'support' | 'accountantMessages' | 'memberships'>;

const newestFirst = (a: { createdAt: Date; id: string }, b: { createdAt: Date; id: string }) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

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
  const owned = await ownedOrganizationsOf(store, input.userId);
  const [rows, tests] = await Promise.all([
    store.support.accountantMessagesOf({ organizationIds: owned, limit: input.limit, before: input.before }),
    store.accountantMessages.listOwnTests({ accountantUserId: input.userId, limit: input.limit, before: input.before }),
  ]);
  const reads = await store.support.readsOf(input.userId, [...new Set(rows.map((r) => r.thread.id))]);
  return [...rows.map((r) => received(r, reads.get(r.thread.id))), ...tests].sort(newestFirst).slice(0, input.limit);
}

/** One message by the id the client holds: a thread message's, or their own row's from before (mapped to its thread message). */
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
  if (found) return received(found.row, found.seenAt, id);
  return store.accountantMessages.getReceived(userId, id);
}

/** Read: the thread up to that message (never a newer one), and the person's own rows up to it (the accountant's send view). */
export async function markReadFromThreads(store: ReaderStore, input: { userId: string; id: string; at: Date }): Promise<boolean> {
  const found = await resolve(store, input.userId, input.id);
  if (!found) return store.accountantMessages.markRead({ recipientUserId: input.userId, id: input.id, at: input.at });
  const upTo = found.row.message.createdAt;
  await store.support.markRead({ threadId: found.row.thread.id, userId: input.userId, at: upTo });
  await store.accountantMessages.markReadUpTo({ recipientUserId: input.userId, organizationId: found.row.thread.organizationId, accountantUserId: found.row.thread.counterpartyUserId, at: upTo });
  return true;
}

/** The unread count /v1/me shows: the accountants' messages after the person's reads, and their own unread tests. */
export async function unreadFromThreads(store: ReaderStore, userId: string): Promise<{ total: number; byProfile: Array<{ profileId: string; count: number }> }> {
  const owned = await ownedOrganizationsOf(store, userId);
  const [byProfile, tests] = await Promise.all([
    store.support.unreadByProfile({ userId, organizationIds: owned, authorKinds: ['accountant'] }),
    store.accountantMessages.listOwnTests({ accountantUserId: userId, limit: 100, before: null }),
  ]);
  const rows = byProfile.map((r) => ({ profileId: r.organizationId, count: r.count }));
  return { total: rows.reduce((n, r) => n + r.count, 0) + tests.filter((t) => t.readAt === null).length, byProfile: rows };
}
