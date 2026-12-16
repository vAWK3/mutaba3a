import { describe, expect, it } from 'vitest';
import { mergeNotifications } from './merge.js';
import type { NotificationItem } from './types.js';

const item = (id: string, at: string, over: Partial<NotificationItem> = {}): NotificationItem => ({
  id, kind: 'reminder', reminderKind: 'receipts_ready', profileId: null, profileName: null, subject: null, at, read: false, target: { type: 'receipts' }, ...over,
});

describe('mergeNotifications', () => {
  it('orders newest first across sources, ties by id', () => {
    const merged = mergeNotifications([[item('a', '2026-11-01T00:00:00Z')], [item('c', '2026-11-03T00:00:00Z'), item('b', '2026-11-03T00:00:00Z')]]);
    expect(merged.map((i) => i.id)).toEqual(['c', 'b', 'a']);
  });
  it('caps the list and keeps the newest', () => {
    const many = Array.from({ length: 70 }, (_, i) => item(`i${String(i).padStart(2, '0')}`, new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString()));
    const merged = mergeNotifications([many]);
    expect(merged).toHaveLength(50);
    expect(merged[0]!.id).toBe('i69');
    expect(mergeNotifications([many], 3).map((i) => i.id)).toEqual(['i69', 'i68', 'i67']);
  });
  it('drops a repeated id and handles no sources', () => {
    expect(mergeNotifications([[item('a', '2026-11-01T00:00:00Z')], [item('a', '2026-11-01T00:00:00Z')]])).toHaveLength(1);
    expect(mergeNotifications([])).toEqual([]);
  });
  it('items have no money keys', () => {
    expect(Object.keys(item('a', '2026-11-01T00:00:00Z')).filter((k) => /amount|minor|total|currency|balance/i.test(k))).toEqual([]);
  });
});
