import { visibilityUserOf, visibleProfileIds } from '../../profile-visibility.js';
import { ownedOrganizationsOf } from '../../support/threads.js';
import { windowStart, type NotificationContext } from '../context.js';
import { NOTIFICATION_LIMIT, type NotificationItem } from '../types.js';

/** The profiles the person owns or co-owns, without a hidden Personal (MUT-2122): the bell lists and lights for these only. */
const visibleOwnedOf = async (ctx: NotificationContext): Promise<string[]> => visibleProfileIds(ctx.store, await visibilityUserOf(ctx.store, ctx.userId), await ownedOrganizationsOf(ctx.store, ctx.userId));

/**
 * Messages (an accountant's, newest per thread) and document inquiries (MUT-1561, unread ones) on the profiles the person
 * owns or co-owns. Read is the person's own `SupportThreadRead`, the same mark Messages writes, so opening a thread in
 * either place clears both. Staff see no threads of a profile they do not own.
 */
export async function threadItems(ctx: NotificationContext): Promise<NotificationItem[]> {
  const { store, userId } = ctx;
  const owned = await visibleOwnedOf(ctx);
  if (owned.length === 0) return [];
  const since = windowStart(ctx.now).getTime();
  const [messageRows, inquiryRows] = await Promise.all([
    store.support.accountantMessagesOf({ organizationIds: owned, limit: NOTIFICATION_LIMIT, before: null }),
    Promise.all(owned.map((organizationId) => store.support.unreadThreadsOf({ userId, organizationId, kinds: ['document_inquiry'], authorKinds: ['accountant'] }).then((rows) => rows.map((r) => ({ ...r, organizationId }))))),
  ]);
  const newestPerThread = new Map<string, (typeof messageRows)[number]>();
  for (const row of messageRows) if (!newestPerThread.has(row.thread.id) && row.message.createdAt.getTime() >= since) newestPerThread.set(row.thread.id, row);
  const reads = await store.support.readsOf(userId, [...newestPerThread.keys()]);
  const names = new Map<string, string | null>();
  const nameOf = async (profileId: string) => {
    if (!names.has(profileId)) names.set(profileId, (await store.organizations.getById(profileId))?.name ?? null);
    return names.get(profileId) ?? null;
  };
  const messages = await Promise.all(
    [...newestPerThread.values()].map(async ({ message, thread }): Promise<NotificationItem> => {
      const seen = reads.get(thread.id);
      return {
        id: `message:${thread.id}`,
        kind: 'message',
        reminderKind: null,
        profileId: thread.organizationId,
        profileName: await nameOf(thread.organizationId),
        subject: message.authorName,
        at: message.createdAt.toISOString(),
        read: seen !== undefined && seen.getTime() >= message.createdAt.getTime(),
        target: { type: 'thread', threadId: thread.id, profileId: thread.organizationId },
      };
    }),
  );
  const inquiries = await Promise.all(
    inquiryRows.flat().map(async (r): Promise<NotificationItem> => ({
      id: `inquiry:${r.threadId}`,
      kind: 'inquiry',
      reminderKind: null,
      profileId: r.organizationId,
      profileName: await nameOf(r.organizationId),
      subject: r.latestAuthorName,
      at: r.latestAt.toISOString(),
      read: false,
      target: { type: 'thread', threadId: r.threadId, profileId: r.organizationId },
    })),
  );
  return [...messages, ...inquiries];
}

/** Every unread accountant message or inquiry thread on an owned profile; one query per profile, run together. */
async function unreadThreads(ctx: NotificationContext): Promise<Array<{ threadId: string }>> {
  const owned = await visibleOwnedOf(ctx);
  const rows = await Promise.all(owned.map((organizationId) => ctx.store.support.unreadThreadsOf({ userId: ctx.userId, organizationId, kinds: ['accountant', 'document_inquiry'], authorKinds: ['accountant'] })));
  return rows.flat();
}

export async function threadsUnread(ctx: NotificationContext): Promise<boolean> {
  return (await unreadThreads(ctx)).length > 0;
}

/** MUT-2619: the person's own read marks, on every thread that lights the dot, listed or older than the bell's window. */
export async function markAllThreadsRead(ctx: NotificationContext): Promise<void> {
  for (const { threadId } of await unreadThreads(ctx)) await ctx.store.support.markRead({ threadId, userId: ctx.userId, at: ctx.now });
}
