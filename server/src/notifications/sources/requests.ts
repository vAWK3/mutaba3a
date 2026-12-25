import type { AccountantClientRequestRecord } from '../../repositories/ports.js';
import type { NotificationContext } from '../context.js';
import type { NotificationItem } from '../types.js';

/** The read receipt's key: the request and its last change, so a resend is unread again. */
export const requestReadKey = (r: Pick<AccountantClientRequestRecord, 'id' | 'createdAt' | 'resentAt'>): string => `request:${r.id}:${(r.resentAt ?? r.createdAt).getTime()}`;

async function pendingRequests(ctx: NotificationContext): Promise<AccountantClientRequestRecord[]> {
  if (!ctx.accountantRequests) return [];
  return ctx.store.accountantRequests.listPendingForTarget({ userId: ctx.userId, email: ctx.userEmail, at: ctx.now });
}

/** An accountant's request to take the person on as a client, waiting for an answer. The person's own, never another's. */
export async function requestItems(ctx: NotificationContext): Promise<NotificationItem[]> {
  const requests = await pendingRequests(ctx);
  if (requests.length === 0) return [];
  const [read, accountants] = await Promise.all([
    ctx.store.notifications.readRequestKeys(ctx.userId, requests.map(requestReadKey)),
    Promise.all(requests.map((r) => ctx.store.users.getById(r.accountantUserId))),
  ]);
  return requests.map((r, i) => ({
    id: `request:${r.id}`,
    kind: 'request' as const,
    reminderKind: null,
    profileId: null,
    profileName: null,
    subject: accountants[i]?.displayName ?? null,
    at: (r.resentAt ?? r.createdAt).toISOString(),
    read: read.has(requestReadKey(r)),
    target: { type: 'request' as const, requestId: r.id },
  }));
}

export async function requestsUnread(ctx: NotificationContext): Promise<boolean> {
  const requests = await pendingRequests(ctx);
  if (requests.length === 0) return false;
  const read = await ctx.store.notifications.readRequestKeys(ctx.userId, requests.map(requestReadKey));
  return requests.some((r) => !read.has(requestReadKey(r)));
}

export async function markAllRequestsRead(ctx: NotificationContext): Promise<void> {
  for (const request of await pendingRequests(ctx)) await ctx.store.notifications.markRequestRead({ userId: ctx.userId, requestKey: requestReadKey(request), at: ctx.now });
}

/** The pending request the person may mark read, with its key; null when it is not theirs or no longer pending. */
export async function pendingRequestOf(ctx: NotificationContext, requestId: string): Promise<AccountantClientRequestRecord | null> {
  return (await pendingRequests(ctx)).find((r) => r.id === requestId) ?? null;
}
