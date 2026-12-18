import { describe, expect, it } from 'vitest';
import { destinationOf, isReminderKind, type NotificationItem } from '../notificationRules';

const P = '11111111-1111-4111-8111-111111111111';
const item = (over: Partial<NotificationItem>): NotificationItem => ({
  id: 'x:1', kind: 'reminder', reminderKind: null, profileId: P, profileName: 'Nour Studio', subject: null, at: '2026-12-16T08:00:00.000Z', read: false, target: { type: 'accountant' }, ...over,
});

describe('where a notification row leads', () => {
  it('a request opens its drawer over the current page', () => {
    expect(destinationOf(item({ kind: 'request', profileId: null, target: { type: 'request', requestId: 'r1' } }))).toEqual({ kind: 'request', requestId: 'r1' });
  });
  it('a thread opens the conversations of its own profile', () => {
    expect(destinationOf(item({ kind: 'message', target: { type: 'thread', threadId: 't1', profileId: P } }))).toEqual({ kind: 'page', to: `/p/${P}`, search: { talks: P } });
  });
  it('receipts open that profile’s Expenses', () => {
    expect(destinationOf(item({ reminderKind: 'receipts_ready', target: { type: 'receipts', profileId: P } }))).toEqual({ kind: 'page', to: `/p/${P}/expenses` });
  });
  it('a period sent by a client opens the client’s book; an accountant’s ask opens the profile', () => {
    expect(destinationOf(item({ reminderKind: 'period_ready', target: { type: 'period', profileId: P, periodKey: '2026-10' } }))).toEqual({ kind: 'page', to: `/client-books/${P}` });
    expect(destinationOf(item({ reminderKind: 'receipts_asked', target: { type: 'period', profileId: P } }))).toEqual({ kind: 'page', to: `/p/${P}` });
  });
  it('an item with no profile and no page leads nowhere', () => {
    expect(destinationOf(item({ profileId: null, target: { type: 'accountant' } }))).toBeNull();
    expect(destinationOf(item({ kind: 'request', target: { type: 'request' } }))).toBeNull();
  });
  it('a quote accepted on its link opens that quote (MUT-2214)', () => {
    expect(destinationOf(item({ reminderKind: 'quote_accepted', target: { type: 'document', profileId: P, documentId: 'd1' } }))).toEqual({ kind: 'page', to: `/p/${P}/documents/issued/d1` });
  });
  it('knows the pushed reminders only', () => {
    expect(isReminderKind('quote_accepted')).toBe(true);
    expect(isReminderKind('period_ready')).toBe(true);
    expect(isReminderKind('later_kind')).toBe(false);
    expect(isReminderKind(null)).toBe(false);
  });
});
