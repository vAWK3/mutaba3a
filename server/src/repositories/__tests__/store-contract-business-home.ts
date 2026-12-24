import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-2043 (epic MUT-2041, ADR-630) contract, in memory and on Postgres: the business Home's two store reads that are
 * new SQL. `support.unreadThreadsOf` (the Accountant section) and `customerReminders` (the overdue card's Remind mark).
 * The Postgres store is shared with other suites, so each check reads only what it wrote.
 */
export function describeBusinessHomeStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  // After 1970: "unread" counts from the epoch for someone who never read (MUT-2471).
  const year = 1971 + Math.floor(Math.random() * 29);
  const at = (minute: number) => new Date(Date.UTC(year, 2, 3, 8, minute));

  async function person(store: LedgerStore, displayName = 'Rana Haddad') {
    const { user, personalOrganization } = await store.users.create({ email: `t-${unique()}@home.ps`, displayName, passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return { user, org: personalOrganization };
  }

  describe(`${name} business Home store (MUT-2043)`, () => {
    it('unreadThreadsOf: per thread of the asked kinds, the accountant’s messages after the person’s read, newest first', async () => {
      const store = await makeStore();
      const client = await person(store);
      const accountant = await person(store, 'Hadi Khatib');
      const pair = (await store.support.pairThread({ organizationId: client.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(1) })).thread;
      const inquiry = await store.support.createConversation({ kind: 'document_inquiry', organizationId: client.org.id, counterpartyUserId: accountant.user.id, subjectType: 'expense', subjectId: '00000000-0000-4000-8000-000000000001', locale: 'ar', channel: 'web', at: at(1) });
      const access = await store.support.createConversation({ kind: 'access_request', organizationId: client.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(1) });
      const say = (threadId: string, minute: number, authorKind: 'accountant' | 'person' = 'accountant') =>
        store.support.appendConversationMessage({ threadId, message: { authorKind, authorUserId: authorKind === 'accountant' ? accountant.user.id : client.user.id, kind: 'message', body: 'Hi', draftUsed: false, authorName: authorKind === 'accountant' ? 'Hadi Khatib' : null, createdAt: at(minute) }, writerUserId: authorKind === 'accountant' ? accountant.user.id : client.user.id });
      // The person's own message moves their read forward (appendConversationMessage), so it comes first.
      await say(pair.id, 4, 'person');
      await say(pair.id, 5);
      await say(pair.id, 6);
      await say(inquiry.id, 8);
      await say(access.id, 9);
      const ask = () => store.support.unreadThreadsOf({ userId: client.user.id, organizationId: client.org.id, kinds: ['accountant', 'document_inquiry'], authorKinds: ['accountant'] });
      expect(await ask()).toEqual([
        { threadId: inquiry.id, kind: 'document_inquiry', unread: 1, latestAt: at(8), latestAuthorName: 'Hadi Khatib' },
        { threadId: pair.id, kind: 'accountant', unread: 2, latestAt: at(6), latestAuthorName: 'Hadi Khatib' },
      ]);
      await store.support.markRead({ threadId: pair.id, userId: client.user.id, at: at(5) });
      expect((await ask()).find((r) => r.threadId === pair.id)).toMatchObject({ unread: 1, latestAt: at(6) });
      await store.support.markRead({ threadId: inquiry.id, userId: client.user.id, at: at(8) });
      expect((await ask()).map((r) => r.threadId)).toEqual([pair.id]);
      expect(await store.support.unreadThreadsOf({ userId: client.user.id, organizationId: client.org.id, kinds: [], authorKinds: ['accountant'] })).toEqual([]);
    });

    it('customerReminders: the last mark wins, per profile; another profile’s customer is refused', async () => {
      const store = await makeStore();
      const owner = await person(store);
      const other = await person(store);
      const customer = await store.customers.create({ organizationId: owner.org.id, name: 'Haddad', email: null, phone: null, notes: null }, at(0));
      const theirs = await store.customers.create({ organizationId: other.org.id, name: 'Khatib', email: null, phone: null, notes: null }, at(0));
      expect(await store.customerReminders.lastRemindedOf(owner.org.id, [customer.id])).toEqual(new Map());
      expect(await store.customerReminders.markReminded({ organizationId: owner.org.id, customerId: customer.id, userId: owner.user.id, at: at(10) })).toBe(true);
      expect(await store.customerReminders.markReminded({ organizationId: owner.org.id, customerId: customer.id, userId: owner.user.id, at: at(20) })).toBe(true);
      expect(await store.customerReminders.markReminded({ organizationId: owner.org.id, customerId: theirs.id, userId: owner.user.id, at: at(20) })).toBe(false);
      expect(await store.customerReminders.lastRemindedOf(owner.org.id, [customer.id, theirs.id])).toEqual(new Map([[customer.id, at(20)]]));
      expect(await store.customerReminders.lastRemindedOf(other.org.id, [customer.id])).toEqual(new Map());
      expect(await store.customerReminders.lastRemindedOf(owner.org.id, [])).toEqual(new Map());
    });

    it('customerReminders (MUT-2006): a history per currency, Undo inside the window only, the latest falling back', async () => {
      const store = await makeStore();
      const owner = await person(store);
      const other = await person(store);
      const customer = await store.customers.create({ organizationId: owner.org.id, name: 'Haddad', email: null, phone: null, notes: null }, at(0));
      const theirs = await store.customers.create({ organizationId: other.org.id, name: 'Khatib', email: null, phone: null, notes: null }, at(0));
      const input = (over: Partial<Parameters<typeof store.customerReminders.record>[0]> = {}) => ({ organizationId: owner.org.id, customerId: customer.id, userId: owner.user.id, at: at(10), currency: 'ILS', channel: 'WHATSAPP' as const, messageLanguage: 'ar', receivableIds: [] as string[], ...over });
      expect(await store.customerReminders.record(input({ customerId: theirs.id }))).toBeNull();
      const first = (await store.customerReminders.record(input()))!;
      const second = (await store.customerReminders.record(input({ at: at(20), currency: 'USD', channel: 'COPY' })))!;
      const third = (await store.customerReminders.record(input({ at: at(30) })))!;
      expect((await store.customerReminders.history(owner.org.id, customer.id, { limit: 20 })).map((r) => r.id)).toEqual([third.id, second.id, first.id]);
      expect((await store.customerReminders.history(owner.org.id, customer.id, { currency: 'USD', limit: 20 })).map((r) => r.id)).toEqual([second.id]);
      expect([...(await store.customerReminders.lastByCurrency(owner.org.id, customer.id)).entries()].map(([c, r]) => [c, r.id]).sort()).toEqual([['ILS', third.id], ['USD', second.id]]);
      expect(await store.customerReminders.lastRemindedOf(owner.org.id, [customer.id])).toEqual(new Map([[customer.id, at(30)]]));
      // Undo: someone else's, and past the window, fail; the person's own inside it works once and the latest falls back.
      expect(await store.customerReminders.undo({ organizationId: owner.org.id, id: third.id, userId: other.user.id, at: at(30), windowMs: 10_000 })).toBe(false);
      expect(await store.customerReminders.undo({ organizationId: owner.org.id, id: third.id, userId: owner.user.id, at: new Date(at(30).getTime() + 11_000), windowMs: 10_000 })).toBe(false);
      expect(await store.customerReminders.undo({ organizationId: owner.org.id, id: third.id, userId: owner.user.id, at: new Date(at(30).getTime() + 5_000), windowMs: 10_000 })).toBe(true);
      expect(await store.customerReminders.undo({ organizationId: owner.org.id, id: third.id, userId: owner.user.id, at: new Date(at(30).getTime() + 6_000), windowMs: 10_000 })).toBe(false);
      expect(await store.customerReminders.lastRemindedOf(owner.org.id, [customer.id])).toEqual(new Map([[customer.id, at(20)]]));
      expect((await store.customerReminders.history(owner.org.id, customer.id, { currency: 'ILS', limit: 20 })).map((r) => r.id)).toEqual([first.id]);
    });
  });
}
