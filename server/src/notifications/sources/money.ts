import { firmRoleOf, roleCell } from '../../auth/firm-roles.js';
import { visibilityUserOf, visibleProfileIds } from '../../profile-visibility.js';
import type { PaymentRecord } from '../../repositories/ports.js';
import { profileNameFor, windowStart, type NotificationContext } from '../context.js';
import { NOTIFICATION_LIMIT, type NotificationItem } from '../types.js';

/**
 * MUT-2619 (ADR-790): money received that someone else recorded (or Malafat did), on a business the person owns or
 * keeps the books of. Derived when the bell is read, never stored and never pushed, so a corrected amount shows
 * corrected and a reversed payment leaves. A role that doesn't read payments gets no row, and so no accountant.
 */

export const moneyReadKey = (paymentId: string): string => `money:${paymentId}`;

async function receivedByOthers(ctx: NotificationContext): Promise<PaymentRecord[]> {
  if (!ctx.moneyNotices) return [];
  const memberships = await ctx.store.memberships.listByUser(ctx.userId);
  const reading = await Promise.all(
    memberships.map(async (m) => {
      const organization = await ctx.store.organizations.getById(m.organizationId);
      if (!organization) return null;
      const role = firmRoleOf(organization, m.role);
      return !role || roleCell('payments', role) !== 'none' ? m : null;
    }),
  );
  const readers = reading.filter((m) => m !== null);
  if (readers.length === 0) return [];
  const visible = await visibleProfileIds(ctx.store, await visibilityUserOf(ctx.store, ctx.userId), readers.map((m) => m.organizationId));
  // Nothing from before the person joined is news to them.
  const joined = new Map(readers.map((m) => [m.organizationId, m.createdAt.getTime()]));
  const rows = await ctx.store.payments.recentReceivedFromOthers(visible, ctx.userId, windowStart(ctx.now), NOTIFICATION_LIMIT);
  return rows.filter((p) => p.createdAt.getTime() >= joined.get(p.organizationId)!);
}

export async function moneyItems(ctx: NotificationContext): Promise<NotificationItem[]> {
  const payments = await receivedByOthers(ctx);
  if (payments.length === 0) return [];
  const read = await ctx.store.notifications.readRequestKeys(ctx.userId, payments.map((p) => moneyReadKey(p.id)));
  return Promise.all(
    payments.map(async (p): Promise<NotificationItem> => {
      const customer = p.customerId ? await ctx.store.customers.getById(p.organizationId, p.customerId) : null;
      return {
        id: moneyReadKey(p.id),
        kind: 'reminder',
        reminderKind: 'money_received',
        profileId: p.organizationId,
        profileName: await profileNameFor(ctx, p.organizationId),
        subject: null,
        money: { headline: 'RECEIVED', amountMinor: p.amountMinor.toString(), currency: p.currency, party: customer?.name ?? null },
        at: p.createdAt.toISOString(),
        read: read.has(moneyReadKey(p.id)),
        target: { type: 'payment', profileId: p.organizationId, paymentId: p.id },
      };
    }),
  );
}

export async function moneyUnread(ctx: NotificationContext): Promise<boolean> {
  const payments = await receivedByOthers(ctx);
  if (payments.length === 0) return false;
  const read = await ctx.store.notifications.readRequestKeys(ctx.userId, payments.map((p) => moneyReadKey(p.id)));
  return payments.some((p) => !read.has(moneyReadKey(p.id)));
}

/** Marks the person's own money row read; false when they have no such row. */
export async function markMoneyRead(ctx: NotificationContext, paymentId: string): Promise<boolean> {
  if (!(await receivedByOthers(ctx)).some((p) => p.id === paymentId)) return false;
  await ctx.store.notifications.markRequestRead({ userId: ctx.userId, requestKey: moneyReadKey(paymentId), at: ctx.now });
  return true;
}

export async function markAllMoneyRead(ctx: NotificationContext): Promise<void> {
  const payments = await receivedByOthers(ctx);
  const read = await ctx.store.notifications.readRequestKeys(ctx.userId, payments.map((p) => moneyReadKey(p.id)));
  for (const p of payments) if (!read.has(moneyReadKey(p.id))) await ctx.store.notifications.markRequestRead({ userId: ctx.userId, requestKey: moneyReadKey(p.id), at: ctx.now });
}
