import { NOTIFICATION_LIMIT, type NotificationItem } from './types.js';

/** Newest first (ties by id, so the order is stable), capped. Pure. */
export function mergeNotifications(sources: ReadonlyArray<readonly NotificationItem[]>, limit: number = NOTIFICATION_LIMIT): NotificationItem[] {
  const seen = new Set<string>();
  return sources
    .flat()
    .filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1))
    .slice(0, limit);
}
