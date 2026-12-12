import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-1711 (ADR-508, AC2 and AC3's storage) contract: conversations share the support tables and the desk never sees one,
 * in memory and on Postgres. One thread of each kind beside a support thread; every desk method reads the support one
 * only. Then the conversation methods: one pair thread, kept ids, per-person reads, the inbox order and the logs. The
 * Postgres store is shared with other suites, so each check reads only what it wrote.
 */
export function describeAccountantThreadStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  /**
   * A past year of its own per run, so the desk's range reads (metrics) see only these rows, and its purge (which reads
   * every support thread older than the cutoff) can reach no other suite's rows on a shared database.
   */
  const year = 1950 + Math.floor(Math.random() * 50);
  const at = (minute: number) => new Date(Date.UTC(year, 2, 3, 8, minute));

  async function person(store: LedgerStore, displayName = 'Rana Haddad') {
    const { user, personalOrganization } = await store.users.create({ email: `t-${unique()}@threads.ps`, displayName, passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return { user, org: personalOrganization };
  }

  async function seedEveryKind(store: LedgerStore) {
    const client = await person(store);
    const accountant = await person(store, 'Hadi Khatib');
    const support = await store.support.createThread({
      thread: { userId: client.user.id, organizationId: client.org.id, requesterEmail: null, locale: 'ar', category: 'how_to', priority: 'P2', channel: 'web', context: null, replyBy: at(600), lastMessageAt: at(1), incidentLink: null, createdAt: at(1) },
      message: { authorKind: 'person', authorUserId: client.user.id, kind: 'message', body: 'Help', draftUsed: false, createdAt: at(1) },
    });
    const pair = (await store.support.pairThread({ organizationId: client.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(2) })).thread;
    const inquiry = await store.support.createConversation({ kind: 'document_inquiry', organizationId: client.org.id, counterpartyUserId: accountant.user.id, subjectType: 'expense', subjectId: '00000000-0000-4000-8000-000000000001', locale: 'ar', channel: 'web', at: at(3) });
    const access = await store.support.createConversation({ kind: 'access_request', organizationId: client.org.id, counterpartyUserId: accountant.user.id, parentThreadId: null, locale: 'ar', channel: 'web', at: at(4) });
    // A staff-looking reply on a conversation must never light the desk's unread dot or count in its numbers.
    for (const t of [pair, inquiry, access]) {
      await store.support.appendConversationMessage({ threadId: t.id, message: { authorKind: 'accountant', authorUserId: accountant.user.id, kind: 'message', body: 'Hi', draftUsed: false, authorName: 'Hadi Khatib', createdAt: at(5) }, writerUserId: accountant.user.id });
    }
    return { client, accountant, support: support.thread, conversations: [pair, inquiry, access] };
  }

  describe(`${name} accountant threads store (MUT-1711)`, () => {
    it('the desk reads kind = support only: queue, Help list, unread dot, nudges, numbers, purge, reply token, operator read', async () => {
      const store = await makeStore();
      const { client, support, conversations } = await seedEveryKind(store);
      const ids = new Set(conversations.map((t) => t.id));
      for (const t of conversations) expect(await store.support.getThread(t.id)).toBeNull();
      expect((await store.support.listMine({ userId: client.user.id, limit: 50, after: null })).map((t) => t.id)).toEqual([support.id]);
      expect(await store.support.hasUnreadReply(client.user.id)).toBe(false);
      const queue = await store.support.queue({ statuses: ['open', 'waiting_on_person', 'closed'], limit: 1000, after: null });
      expect(queue.some((t) => ids.has(t.id))).toBe(false);
      expect((await store.support.nudgeCandidates()).some((t) => ids.has(t.id))).toBe(false);
      const metrics = await store.support.metricRows({ from: at(0), to: at(60) });
      expect(metrics.opened).toHaveLength(1);
      expect(metrics.staffReplies).toBe(0);
      expect(await store.support.countCallsOffered({ userId: client.user.id, from: at(0), to: at(60) })).toBe(0);
      // The 24-month purge is the desk's: a conversation stays while its profile does.
      await store.support.purgeBefore(at(30));
      expect(await store.support.getThread(support.id)).toBeNull();
      for (const t of conversations) expect(await store.support.getConversation(t.id)).not.toBeNull();
    });

    it('a support thread is no conversation; one pair thread per profile and accountant, even when asked at once', async () => {
      const store = await makeStore();
      const { support, client, accountant, conversations } = await seedEveryKind(store);
      expect(await store.support.getConversation(support.id)).toBeNull();
      const [a, b] = await Promise.all([
        store.support.pairThread({ organizationId: client.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(9) }),
        store.support.pairThread({ organizationId: client.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'ios', at: at(9) }),
      ]);
      expect(a.thread.id).toBe(conversations[0]!.id);
      expect(b.thread.id).toBe(conversations[0]!.id);
      expect([a.created, b.created]).toEqual([false, false]);
      expect(a.thread).toMatchObject({ kind: 'accountant', organizationId: client.org.id, counterpartyUserId: accountant.user.id });
    });

    it('keeps a given message id, moves the last-message time, and reads only forward, per person', async () => {
      const store = await makeStore();
      const { client, accountant } = await seedEveryKind(store);
      const owner2 = await person(store, 'Sami');
      const pair = (await store.support.pairThread({ organizationId: client.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(2) })).thread;
      const id = randomUUID();
      const written = await store.support.appendConversationMessage({ threadId: pair.id, message: { id, authorKind: 'accountant', authorUserId: accountant.user.id, kind: 'message', body: 'Receipts?', draftUsed: false, authorName: 'Hadi Khatib', sendId: null, createdAt: at(10) }, writerUserId: accountant.user.id });
      expect(written?.message).toMatchObject({ id, authorKind: 'accountant', authorName: 'Hadi Khatib', sendId: null });
      expect(written?.thread.lastMessageAt).toEqual(at(10));
      expect((await store.support.readsOf(accountant.user.id, [pair.id])).get(pair.id)).toEqual(at(10));
      expect(await store.support.unreadByProfile({ userId: client.user.id, organizationIds: [client.org.id], authorKinds: ['accountant'] })).toEqual([{ organizationId: client.org.id, count: 2 }]);
      await store.support.markRead({ threadId: pair.id, userId: client.user.id, at: at(10) });
      await store.support.markRead({ threadId: pair.id, userId: client.user.id, at: at(6) });
      expect((await store.support.readsOf(client.user.id, [pair.id])).get(pair.id)).toEqual(at(10));
      expect(await store.support.unreadByProfile({ userId: client.user.id, organizationIds: [client.org.id], authorKinds: ['accountant'] })).toEqual([]);
      // A second owner has their own unread.
      expect(await store.support.unreadByProfile({ userId: owner2.user.id, organizationIds: [client.org.id], authorKinds: ['accountant'] })).toEqual([{ organizationId: client.org.id, count: 2 }]);
      expect(await store.support.getConversationMessage(id)).toMatchObject({ message: { id }, thread: { id: pair.id } });
      expect(await store.support.appendConversationMessage({ threadId: client.org.id, message: { authorKind: 'person', authorUserId: null, kind: 'message', body: 'x', draftUsed: false, createdAt: at(11) }, writerUserId: null })).toBeNull();
    });

    it("the accountant's inbox: unread first, then latest; keyset pages; only the profiles given", async () => {
      const store = await makeStore();
      const accountant = await person(store, 'Hadi');
      const clients = [await person(store), await person(store), await person(store)];
      const threads = [];
      for (const [i, c] of clients.entries()) {
        const t = (await store.support.pairThread({ organizationId: c.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(1) })).thread;
        await store.support.appendConversationMessage({ threadId: t.id, message: { authorKind: 'accountant', authorUserId: accountant.user.id, kind: 'message', body: 'Hi', draftUsed: false, authorName: 'Hadi', createdAt: at(10 + i) }, writerUserId: accountant.user.id });
        threads.push(t);
      }
      // The first client answers: unread for the accountant, and on top though it is not the latest.
      await store.support.appendConversationMessage({ threadId: threads[0]!.id, message: { authorKind: 'person', authorUserId: clients[0]!.user.id, kind: 'message', body: 'Sent', draftUsed: false, createdAt: at(11) }, writerUserId: clients[0]!.user.id });
      const orgs = clients.map((c) => c.org.id);
      const all = await store.support.listForAccountant({ accountantUserId: accountant.user.id, organizationIds: orgs, limit: 10, after: null });
      expect(all.map((r) => [r.thread.id, r.unread])).toEqual([
        [threads[0]!.id, true],
        [threads[2]!.id, false],
        [threads[1]!.id, false],
      ]);
      const first = await store.support.listForAccountant({ accountantUserId: accountant.user.id, organizationIds: orgs, limit: 1, after: null });
      const rest = await store.support.listForAccountant({ accountantUserId: accountant.user.id, organizationIds: orgs, limit: 10, after: { unread: first[0]!.unread, lastMessageAt: first[0]!.thread.lastMessageAt, id: first[0]!.thread.id } });
      expect([...first, ...rest].map((r) => r.thread.id)).toEqual(all.map((r) => r.thread.id));
      expect((await store.support.listForAccountant({ accountantUserId: accountant.user.id, organizationIds: [orgs[1]!], limit: 10, after: null })).map((r) => r.thread.id)).toEqual([threads[1]!.id]);
      await store.support.markRead({ threadId: threads[0]!.id, userId: accountant.user.id, at: at(12) });
      expect((await store.support.listForAccountant({ accountantUserId: accountant.user.id, organizationIds: orgs, limit: 10, after: null }))[0]).toMatchObject({ unread: false });
    });

    it("the accountants' messages of a profile newest first with a keyset, and the cadence log with the last message before it", async () => {
      const store = await makeStore();
      const { client, accountant } = await seedEveryKind(store);
      const pair = (await store.support.pairThread({ organizationId: client.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(2) })).thread;
      await store.support.appendConversationMessage({ threadId: pair.id, message: { authorKind: 'person', authorUserId: client.user.id, kind: 'message', body: 'Ok', draftUsed: false, createdAt: at(20) }, writerUserId: client.user.id });
      await store.support.appendConversationMessage({ threadId: pair.id, message: { authorKind: 'accountant', authorUserId: accountant.user.id, kind: 'message', body: 'Thanks', draftUsed: false, authorName: 'Hadi Khatib', createdAt: at(30) }, writerUserId: accountant.user.id });
      const mine = await store.support.accountantMessagesOf({ organizationIds: [client.org.id], limit: 10, before: null });
      const listed = mine.filter((r) => r.thread.id === pair.id);
      expect(listed.map((r) => r.message.body)).toEqual(['Thanks', 'Hi']);
      const older = await store.support.accountantMessagesOf({ organizationIds: [client.org.id], limit: 10, before: { createdAt: listed[0]!.message.createdAt, id: listed[0]!.message.id } });
      expect(older.filter((r) => r.thread.id === pair.id).map((r) => r.message.body)).toEqual(['Hi']);
      const log = (await store.support.accountantConversationLog({ accountantUserId: accountant.user.id, since: at(15) })).filter((r) => r.threadId === pair.id);
      expect(log.map((r) => [r.authorKind, r.createdAt.getTime()])).toEqual([
        ['accountant', at(5).getTime()],
        ['person', at(20).getTime()],
        ['accountant', at(30).getTime()],
      ]);
    });
  });
}
