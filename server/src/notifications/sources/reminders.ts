import { windowStart, profileNameFor, type NotificationContext } from '../context.js';
import { NOTIFICATION_LIMIT, type NotificationItem, type NotificationTarget } from '../types.js';

const targetOf = (kind: NonNullable<NotificationItem['reminderKind']>, profileId: string | null, periodKey: string | null): NotificationTarget => {
  const profile = profileId ? { profileId } : {};
  const period = periodKey ? { periodKey } : {};
  switch (kind) {
    case 'receipts_ready':
      return { type: 'receipts', ...profile };
    case 'accountant_accepted':
      return { type: 'accountant', ...profile };
    case 'receipts_asked':
    case 'period_ready':
      return { type: 'period', ...profile, ...period };
  }
};

/**
 * The reminders the server pushes (ADR-531: receipts_ready, receipts_asked, period_ready, accountant_accepted), from the
 * bell events `EventPush.send` stores. An event whose profile the person can no longer see is left out.
 */
export async function reminderItems(ctx: NotificationContext): Promise<NotificationItem[]> {
  const rows = await ctx.store.notifications.recentOf(ctx.userId, windowStart(ctx.now), NOTIFICATION_LIMIT);
  const names = new Map<string, Promise<string | null>>();
  const nameOf = (id: string) => (names.has(id) ? names.get(id)! : (names.set(id, profileNameFor(ctx, id)), names.get(id)!));
  const items = await Promise.all(
    rows.map(async (r): Promise<NotificationItem | null> => {
      const profileName = r.profileId ? await nameOf(r.profileId) : null;
      if (r.profileId && profileName === null) return null;
      return {
        id: `reminder:${r.id}`,
        kind: 'reminder',
        reminderKind: r.kind,
        profileId: r.profileId,
        profileName,
        subject: r.subjectRef,
        at: r.createdAt.toISOString(),
        read: r.readAt !== null,
        target: targetOf(r.kind, r.profileId, r.subjectRef),
      };
    }),
  );
  return items.filter((i): i is NotificationItem => i !== null);
}

/** One indexed read says whether any event is unread; only then are the visible ones checked, so the dot never lights on a hidden item. */
export async function remindersUnread(ctx: NotificationContext): Promise<boolean> {
  if (!(await ctx.store.notifications.hasUnread(ctx.userId, windowStart(ctx.now)))) return false;
  return (await reminderItems(ctx)).some((i) => !i.read);
}
