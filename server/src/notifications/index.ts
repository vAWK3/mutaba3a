import type { NotificationContext } from './context.js';
import { mergeNotifications } from './merge.js';
import { markAllMoneyRead, markMoneyRead, moneyItems, moneyUnread } from './sources/money.js';
import { markReminderRead, reminderItems, remindersUnread } from './sources/reminders.js';
import { markAllRequestsRead, pendingRequestOf, requestItems, requestReadKey, requestsUnread } from './sources/requests.js';
import { markAllThreadsRead, threadItems, threadsUnread } from './sources/threads.js';
import type { NotificationItem } from './types.js';

export { type NotificationContext } from './context.js';
export type { NotificationItem } from './types.js';

/** The bell's list: newest first, at most 50, from the four sources together. */
export async function listNotifications(ctx: NotificationContext): Promise<NotificationItem[]> {
  return mergeNotifications(await Promise.all([threadItems(ctx), requestItems(ctx), reminderItems(ctx), moneyItems(ctx)]));
}

/** The dot: any source has something unread. The cheap one (an indexed read) goes first and short-circuits the rest. */
export async function hasUnreadNotifications(ctx: NotificationContext): Promise<boolean> {
  if (await remindersUnread(ctx)) return true;
  const [requests, threads, money] = await Promise.all([requestsUnread(ctx), threadsUnread(ctx), moneyUnread(ctx)]);
  return requests || threads || money;
}

/**
 * Marks one item read. Reminders and requests are the bell's own rows; a thread's read is `SupportThreadRead`, which the
 * route already writes through Messages, so it is marked here only for the person's own thread. False: not the person's.
 */
export async function markNotificationRead(ctx: NotificationContext, id: string): Promise<boolean> {
  const split = id.indexOf(':');
  const kind = id.slice(0, split);
  const sourceId = id.slice(split + 1);
  if (split < 0 || !sourceId) return false;
  if (kind === 'reminder') return markReminderRead(ctx, sourceId);
  if (kind === 'money') return markMoneyRead(ctx, sourceId);
  if (kind === 'request') {
    const request = await pendingRequestOf(ctx, sourceId);
    if (!request) return false;
    await ctx.store.notifications.markRequestRead({ userId: ctx.userId, requestKey: requestReadKey(request), at: ctx.now });
    return true;
  }
  if (kind === 'message' || kind === 'inquiry') {
    const items = await threadItems(ctx);
    const item = items.find((i) => i.id === id);
    if (!item?.target.threadId) return false;
    await ctx.store.support.markRead({ threadId: item.target.threadId, userId: ctx.userId, at: ctx.now });
    return true;
  }
  return false;
}

/** MUT-2619: "Mark all read": everything that lights this person's dot, and nothing of anyone else's. */
export async function markAllNotificationsRead(ctx: NotificationContext): Promise<void> {
  await ctx.store.notifications.markAllRead(ctx.userId, ctx.now);
  await Promise.all([markAllRequestsRead(ctx), markAllThreadsRead(ctx), markAllMoneyRead(ctx)]);
}
