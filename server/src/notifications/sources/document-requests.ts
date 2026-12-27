import { lastNewsAt, type ClientDocumentRequest } from '../../document-requests/client-side.js';
import { ownsProfile } from '../../personal-profile.js';
import { visibilityUserOf, visibleProfileIds } from '../../profile-visibility.js';
import { windowStart, type NotificationContext } from '../context.js';
import type { NotificationItem } from '../types.js';

/**
 * MUT-2687 (ADR-801): the open document requests of accountants' offices, on the profiles the person owns. Derived when the
 * bell is read, never stored: one that is answered, cancelled or whose office lost its access leaves by itself. It reads
 * unread again when the office sends a document back or reminds.
 */
export const DOCUMENT_REQUEST_ROW = 'document_request';
const rowId = (requestId: string): string => `${DOCUMENT_REQUEST_ROW}:${requestId}`;
const readKey = ({ row }: ClientDocumentRequest): string => `${rowId(row.id)}:${lastNewsAt(row).getTime()}`;

async function asked(ctx: NotificationContext): Promise<ClientDocumentRequest[]> {
  const reader = ctx.clientRequests;
  if (!reader || !ctx.requestNotices) return [];
  const memberships = await ctx.store.memberships.listByUser(ctx.userId);
  const visible = await visibleProfileIds(ctx.store, await visibilityUserOf(ctx.store, ctx.userId), memberships.map((m) => m.organizationId));
  const organizations = new Map((await ctx.store.organizations.getByIds(visible)).map((o) => [o.id, o]));
  const owned = memberships.filter((m) => {
    const organization = organizations.get(m.organizationId);
    return organization !== undefined && ownsProfile(organization, ctx.userId, m.role);
  });
  const rows = (await Promise.all(owned.map((m) => reader(m.organizationId, ctx.now)))).flat();
  return rows.filter(({ row }) => lastNewsAt(row) >= windowStart(ctx.now));
}

const readKeysOf = async (ctx: NotificationContext, rows: readonly ClientDocumentRequest[]): Promise<Set<string>> => (rows.length === 0 ? new Set() : ctx.store.notifications.readRequestKeys(ctx.userId, rows.map(readKey)));

export async function documentRequestItems(ctx: NotificationContext): Promise<NotificationItem[]> {
  const rows = await asked(ctx);
  const read = await readKeysOf(ctx, rows);
  const profiles = new Map((await ctx.store.organizations.getByIds([...new Set(rows.map(({ row }) => row.organizationId))])).map((o) => [o.id, o.name]));
  return rows.map((request) => {
    const { row, officeName } = request;
    return {
      id: rowId(row.id),
      kind: 'reminder',
      reminderKind: row.snapshot.told?.what === 'SENT_BACK' ? 'document_sent_back' : 'document_request',
      profileId: row.organizationId,
      profileName: profiles.get(row.organizationId) ?? null,
      subject: officeName,
      at: lastNewsAt(row).toISOString(),
      read: read.has(readKey(request)),
      target: { type: 'document_request', profileId: row.organizationId, requestId: row.id },
    };
  });
}

async function unreadOf(ctx: NotificationContext): Promise<ClientDocumentRequest[]> {
  const rows = await asked(ctx);
  const read = await readKeysOf(ctx, rows);
  return rows.filter((r) => !read.has(readKey(r)));
}

export const documentRequestsUnread = async (ctx: NotificationContext): Promise<boolean> => (await unreadOf(ctx)).length > 0;

/** Marks the person's own row read; false when they have no such row. */
export async function markDocumentRequestRead(ctx: NotificationContext, requestId: string): Promise<boolean> {
  const request = (await asked(ctx)).find(({ row }) => row.id === requestId);
  if (!request) return false;
  await ctx.store.notifications.markRequestRead({ userId: ctx.userId, requestKey: readKey(request), at: ctx.now });
  return true;
}

export async function markAllDocumentRequestsRead(ctx: NotificationContext): Promise<void> {
  for (const request of await unreadOf(ctx)) await ctx.store.notifications.markRequestRead({ userId: ctx.userId, requestKey: readKey(request), at: ctx.now });
}
