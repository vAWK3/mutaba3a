import { describe, expect, it } from 'vitest';
import { NOTIFICATION_REMINDER_KINDS, type LedgerStore } from '../ports.js';

/**
 * MUT-2083 (epic MUT-2041, ADR-631) contract, in memory and on Postgres: the bell's own rows (`notifications`). The
 * Postgres store is shared with other suites, so each check reads only what it wrote.
 */
export function describeNotificationsStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const year = 1950 + Math.floor(Math.random() * 50);
  const at = (minute: number) => new Date(Date.UTC(year, 2, 3, 8, minute));
  const profile = '5b7c0000-0000-4000-8000-0000000000aa';

  async function person(store: LedgerStore) {
    const { user } = await store.users.create({ email: `t-${unique()}@bell.ps`, displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return user;
  }

  describe(`${name} notifications store (MUT-2083)`, () => {
    it('record is once per (person, key); recentOf is newest first, windowed and capped; no request receipts in it', async () => {
      const store = await makeStore();
      const user = await person(store);
      expect(await store.notifications.record({ userId: user.id, profileId: profile, kind: 'period_ready', eventKey: 'a', subjectRef: '2026-10', at: at(1) })).toBe(true);
      expect(await store.notifications.record({ userId: user.id, profileId: profile, kind: 'period_ready', eventKey: 'a', subjectRef: '2026-11', at: at(9) })).toBe(false);
      await store.notifications.record({ userId: user.id, profileId: null, kind: 'receipts_ready', eventKey: 'b', subjectRef: null, at: at(3) });
      await store.notifications.record({ userId: user.id, profileId: null, kind: 'receipts_asked', eventKey: 'old', subjectRef: null, at: at(-30) });
      await store.notifications.markRequestRead({ userId: user.id, requestKey: 'request:r1:1', at: at(4) });
      const rows = await store.notifications.recentOf(user.id, at(-10), 10);
      expect(rows.map((r) => [r.kind, r.profileId, r.subjectRef, r.eventKey, r.createdAt.getTime(), r.readAt])).toEqual([
        ['receipts_ready', null, null, 'b', at(3).getTime(), null],
        ['period_ready', profile, '2026-10', 'a', at(1).getTime(), null],
      ]);
      expect(await store.notifications.recentOf(user.id, at(-10), 1)).toHaveLength(1);
      expect(await store.notifications.recentOf((await person(store)).id, at(-10), 10)).toEqual([]);
    });

    it('MUT-2696: keeps an event of every kind the bell has', async () => {
      const store = await makeStore();
      const user = await person(store);
      for (const kind of NOTIFICATION_REMINDER_KINDS) expect(await store.notifications.record({ userId: user.id, profileId: profile, kind, eventKey: kind, subjectRef: null, at: at(1) }), kind).toBe(true);
      expect((await store.notifications.recentOf(user.id, at(-10), 50)).map((r) => r.kind).sort()).toEqual([...NOTIFICATION_REMINDER_KINDS].sort());
    });

    it('hasUnread and markRead: the person’s own event only, first read wins', async () => {
      const store = await makeStore();
      const [user, other] = [await person(store), await person(store)];
      expect(await store.notifications.hasUnread(user.id, at(-10))).toBe(false);
      await store.notifications.record({ userId: user.id, profileId: null, kind: 'receipts_ready', eventKey: 'a', subjectRef: null, at: at(1) });
      expect(await store.notifications.hasUnread(user.id, at(-10))).toBe(true);
      expect(await store.notifications.hasUnread(user.id, at(2))).toBe(false);
      const [row] = await store.notifications.recentOf(user.id, at(-10), 10);
      expect(await store.notifications.markRead(other.id, row!.id, at(5))).toBe(false);
      expect(await store.notifications.markRead(user.id, '00000000-0000-4000-8000-000000000000', at(5))).toBe(false);
      expect(await store.notifications.markRead(user.id, row!.id, at(5))).toBe(true);
      expect(await store.notifications.markRead(user.id, row!.id, at(7))).toBe(true);
      expect((await store.notifications.recentOf(user.id, at(-10), 10))[0]!.readAt).toEqual(at(5));
      expect(await store.notifications.hasUnread(user.id, at(-10))).toBe(false);
    });

    it('request receipts are per person and key; a receipt is not an event, and cannot be marked as one', async () => {
      const store = await makeStore();
      const [user, other] = [await person(store), await person(store)];
      await store.notifications.markRequestRead({ userId: user.id, requestKey: 'request:r1:100', at: at(1) });
      await store.notifications.markRequestRead({ userId: user.id, requestKey: 'request:r1:100', at: at(2) });
      expect([...(await store.notifications.readRequestKeys(user.id, ['request:r1:100', 'request:r1:200']))]).toEqual(['request:r1:100']);
      expect((await store.notifications.readRequestKeys(other.id, ['request:r1:100'])).size).toBe(0);
      expect((await store.notifications.readRequestKeys(user.id, [])).size).toBe(0);
      expect(await store.notifications.hasUnread(user.id, at(-10))).toBe(false);
    });
  });
}
