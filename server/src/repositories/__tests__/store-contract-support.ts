import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import type { LedgerStore } from '../ports.js';
import type { NewSupportMessage, NewSupportThread, SupportSettingsInput, SupportThreadRecord } from '../../support/records.js';
import { defaultSupportSettings, type SupportSettingsRecord } from '../../support/settings.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470) storage contract: the support desk behaves the same in memory and on Postgres.
 * The Postgres store is shared with other suites, so every check reads only the rows this suite wrote (queues are
 * filtered to its own thread ids) and the settings row is put back to the defaults afterwards.
 */
export function describeSupportStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 7, 8, minute));

  async function person(store: LedgerStore, displayName = 'Rana Haddad') {
    const { user, personalOrganization } = await store.users.create({ email: `s-${unique()}@support.ps`, displayName, passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return { user, org: personalOrganization };
  }

  const thread = (over: Partial<NewSupportThread>): NewSupportThread => ({
    userId: null,
    organizationId: null,
    requesterEmail: null,
    locale: 'ar',
    category: 'how_to',
    priority: 'P2',
    channel: 'web',
    context: null,
    replyBy: at(600),
    lastMessageAt: at(1),
    incidentLink: null,
    createdAt: at(1),
    ...over,
  });
  const message = (over: Partial<NewSupportMessage> = {}): NewSupportMessage => ({ authorKind: 'person', authorUserId: null, kind: 'message', body: 'Hello', draftUsed: false, createdAt: at(1), ...over });

  describe(`${name} support store (MUT-1240)`, () => {
    it('creates a thread with its first message; open, unowned, the context kept as written', async () => {
      const store = await makeStore();
      const { user, org } = await person(store);
      const context = { route: '/p/1/expenses', platform: 'web', lastRequestIds: ['a', 'b'] };
      const created = await store.support.createThread({ thread: thread({ userId: user.id, organizationId: org.id, context }), message: message({ authorUserId: user.id, body: 'كيف أضيف مصروفًا؟' }) });
      expect(created.thread).toMatchObject({ userId: user.id, organizationId: org.id, status: 'open', ownerId: null, outcome: null, firstReplyAt: null, closedAt: null, context });
      expect(created.message).toMatchObject({ threadId: created.thread.id, kind: 'message', body: 'كيف أضيف مصروفًا؟', draftUsed: false });
      expect(await store.support.getThread(created.thread.id)).toEqual(created.thread);
      expect(await store.support.getThread('00000000-0000-4000-8000-000000000000')).toBeNull();
    });

    it('a signed-out ask has an address, no user and a null context', async () => {
      const store = await makeStore();
      const { thread: t } = await store.support.createThread({ thread: thread({ requesterEmail: `x-${unique()}@example.test` }), message: message() });
      expect(t).toMatchObject({ userId: null, organizationId: null, context: null });
    });

    it('appendMessage writes the message and the patch together; notes stay out of the person’s list', async () => {
      const store = await makeStore();
      const { user } = await person(store);
      const staff = await person(store, 'Sami Staff');
      const { thread: t } = await store.support.createThread({ thread: thread({ userId: user.id }), message: message({ authorUserId: user.id }) });
      await store.support.appendMessage({ threadId: t.id, message: message({ authorKind: 'staff', authorUserId: staff.user.id, kind: 'note', body: 'internal', createdAt: at(2) }), patch: {} });
      const replied = await store.support.appendMessage({ threadId: t.id, message: message({ authorKind: 'staff', authorUserId: staff.user.id, kind: 'reply', body: 'answer', draftUsed: true, createdAt: at(3) }), patch: { status: 'waiting_on_person', firstReplyAt: at(3), lastMessageAt: at(3) } });
      expect(replied!.thread).toMatchObject({ status: 'waiting_on_person', firstReplyAt: at(3), lastMessageAt: at(3), updatedAt: at(3) });
      expect(replied!.message).toMatchObject({ kind: 'reply', draftUsed: true });
      expect((await store.support.messages(t.id, { includeNotes: true })).map((m) => m.body)).toEqual(['Hello', 'internal', 'answer']);
      expect((await store.support.messages(t.id, { includeNotes: false })).map((m) => m.body)).toEqual(['Hello', 'answer']);
      expect(await store.support.appendMessage({ threadId: '00000000-0000-4000-8000-000000000000', message: message(), patch: {} })).toBeNull();
    });

    it('updateThread changes only what the patch names, clears with null, and is null for a missing thread', async () => {
      const store = await makeStore();
      const staff = await person(store, 'Sami Staff');
      const { thread: t } = await store.support.createThread({ thread: thread({}), message: message() });
      const owned = await store.support.updateThread(t.id, { ownerId: staff.user.id, status: 'closed', outcome: 'answer', closedAt: at(5) }, at(5));
      expect(owned).toMatchObject({ ownerId: staff.user.id, status: 'closed', outcome: 'answer', closedAt: at(5), priority: 'P2', replyBy: t.replyBy, updatedAt: at(5) });
      const reopened = await store.support.updateThread(t.id, { status: 'open', outcome: null, closedAt: null }, at(6));
      expect(reopened).toMatchObject({ ownerId: staff.user.id, status: 'open', outcome: null, closedAt: null });
      expect(await store.support.updateThread('00000000-0000-4000-8000-000000000000', { status: 'open' }, at(6))).toBeNull();
    });

    it('listMine: the person’s own threads, latest message first, keyset by (lastMessageAt, id)', async () => {
      const store = await makeStore();
      const a = await person(store);
      const b = await person(store);
      const ids: string[] = [];
      for (const minute of [1, 3, 2]) ids.push((await store.support.createThread({ thread: thread({ userId: a.user.id, lastMessageAt: at(minute), createdAt: at(minute) }), message: message() })).thread.id);
      await store.support.createThread({ thread: thread({ userId: b.user.id }), message: message() });
      const all = await store.support.listMine({ userId: a.user.id, limit: 10, after: null });
      expect(all.map((t) => t.id)).toEqual([ids[1], ids[2], ids[0]]);
      const page = await store.support.listMine({ userId: a.user.id, limit: 1, after: null });
      const rest = await store.support.listMine({ userId: a.user.id, limit: 10, after: { lastMessageAt: page[0]!.lastMessageAt, id: page[0]!.id } });
      expect(rest.map((t) => t.id)).toEqual([ids[2], ids[0]]);
    });

    it('queue: reply-by ascending; status, owner, unassigned and priority filters; keyset paging', async () => {
      const store = await makeStore();
      const staff = await person(store, 'Sami Staff');
      const mk = async (minute: number, over: Partial<NewSupportThread> = {}) => (await store.support.createThread({ thread: thread({ replyBy: at(minute), ...over }), message: message() })).thread;
      const late = await mk(300, { priority: 'P3' });
      const soon = await mk(100, { priority: 'P1' });
      const mid = await mk(200);
      const closed = await mk(50);
      await store.support.updateThread(closed.id, { status: 'closed', outcome: 'guide', closedAt: at(9) }, at(9));
      await store.support.updateThread(mid.id, { ownerId: staff.user.id }, at(9));
      const mine = new Set([late.id, soon.id, mid.id, closed.id]);
      const q = async (filter: Partial<Parameters<LedgerStore['support']['queue']>[0]>) =>
        (await store.support.queue({ statuses: ['open', 'waiting_on_person'], limit: 1000, after: null, ...filter })).filter((t: SupportThreadRecord) => mine.has(t.id)).map((t) => t.id);
      expect(await q({})).toEqual([soon.id, mid.id, late.id]);
      expect(await q({ statuses: ['closed'] })).toEqual([closed.id]);
      expect(await q({ ownerId: staff.user.id })).toEqual([mid.id]);
      expect(await q({ unassigned: true })).toEqual([soon.id, late.id]);
      expect(await q({ priority: 'P1' })).toEqual([soon.id]);
      expect(await q({ after: { replyBy: at(100), id: soon.id } })).toEqual([mid.id, late.id]);
    });

    it('claimView: once per operator and thread within the window, again after it', async () => {
      const store = await makeStore();
      const op = await person(store, 'Sami Staff');
      const other = await person(store, 'Nadia Staff');
      const { thread: t } = await store.support.createThread({ thread: thread({}), message: message() });
      const claim = (operatorUserId: string, minute: number) => store.support.claimView({ threadId: t.id, operatorUserId, at: at(minute), since: at(minute - 60) });
      expect(await claim(op.user.id, 10)).toBe(true);
      expect(await claim(op.user.id, 30)).toBe(false);
      expect(await claim(other.user.id, 30)).toBe(true);
      expect(await claim(op.user.id, 71)).toBe(true);
      expect(await claim(op.user.id, 100)).toBe(false);
    });

    it('settings: defaults until saved; a save round-trips', async () => {
      const store = await makeStore();
      const before = await store.support.settings();
      const strip = ({ timezone, workingDays, startMinute, endMinute, holidays, replyName, retentionMonths, screenshotRetentionMonths, hourlyCostMinor, callAllowance }: SupportSettingsRecord): SupportSettingsInput => ({ timezone, workingDays, startMinute, endMinute, holidays, replyName, retentionMonths, screenshotRetentionMonths, hourlyCostMinor, callAllowance });
      const save = strip({ ...defaultSupportSettings(), workingDays: [0, 1, 2, 3, 4], holidays: ['2026-12-25'], replyName: 'full_name', retentionMonths: 12, screenshotRetentionMonths: 6, hourlyCostMinor: 7000 });
      try {
        const saved = await store.support.saveSettings(save, at(20));
        expect(saved).toEqual({ ...save, updatedAt: at(20) });
        expect(await store.support.settings()).toEqual(saved);
      } finally {
        await store.support.saveSettings(strip(before), at(21));
      }
    });

    it('saved replies: create, list by title, delete once', async () => {
      const store = await makeStore();
      const title = `zz-${unique()}`;
      const r = await store.support.createSavedReply({ title, body: { ar: 'افتح الرابط', en: 'Open the link' }, at: at(1) });
      expect(r).toMatchObject({ title, body: { ar: 'افتح الرابط', en: 'Open the link' }, createdAt: at(1), updatedAt: at(1) });
      expect((await store.support.savedReplies()).find((x) => x.id === r.id)).toEqual(r);
      expect(await store.support.deleteSavedReply(r.id)).toBe(true);
      expect(await store.support.deleteSavedReply(r.id)).toBe(false);
    });

    it('staff names: the support name when set, unknown ids left out', async () => {
      const store = await makeStore();
      const op = await person(store, 'Sami Staff');
      expect(await store.support.staffNames([op.user.id, '00000000-0000-4000-8000-000000000000'])).toEqual([{ userId: op.user.id, supportName: null, displayName: 'Sami Staff', email: op.user.email }]);
      await store.support.setSupportName(op.user.id, 'Sami');
      expect((await store.support.staffNames([op.user.id]))[0]!.supportName).toBe('Sami');
      await store.support.setSupportName(op.user.id, null);
      expect((await store.support.staffNames([op.user.id]))[0]!.supportName).toBeNull();
    });

    it('metricRows (MUT-1246): threads opened, outcomes closed and staff replies inside [from, to), no text', async () => {
      const store = await makeStore();
      // A window no other suite or earlier run writes to (a year of its own per run), so counts are exact on a shared
      // database: a fixed year kept the rows of every earlier test:db run inside the window.
      const year = 2100 + Math.floor(Math.random() * 7000);
      const day = (d: number, h = 8) => new Date(Date.UTC(year, 2, d, h));
      const mk = async (over: Partial<NewSupportThread>) => (await store.support.createThread({ thread: thread({ requesterEmail: `m-${unique()}@example.test`, ...over }), message: message({ createdAt: over.createdAt ?? day(3) }) })).thread;
      const a = await mk({ createdAt: day(3), category: 'signin', priority: 'P1', channel: 'ios', replyBy: day(3, 12) });
      await mk({ createdAt: day(4), channel: 'email' });
      await mk({ createdAt: day(2, 23) }); // before the window
      await mk({ createdAt: day(5) }); // at the window's end: excluded
      await store.support.appendMessage({ threadId: a.id, message: message({ authorKind: 'staff', kind: 'reply', createdAt: day(3, 9) }), patch: { firstReplyAt: day(3, 9) } });
      await store.support.appendMessage({ threadId: a.id, message: message({ authorKind: 'staff', kind: 'note', createdAt: day(3, 9) }), patch: {} });
      await store.support.updateThread(a.id, { status: 'closed', outcome: 'guide', closedAt: day(4) }, day(4));
      const rows = await store.support.metricRows({ from: day(3, 0), to: day(5, 0) });
      expect(rows.opened).toHaveLength(2);
      expect(rows.opened.find((t) => t.category === 'signin')).toEqual({ createdAt: day(3), channel: 'ios', category: 'signin', priority: 'P1', replyBy: day(3, 12), firstReplyAt: day(3, 9) });
      expect(rows.closedOutcomes).toEqual(['guide']);
      expect(rows.staffReplies).toBe(1);
    });

    it('closing an account deletes its threads and the ones asked from its address, any case; other people\'s stay (M3)', async () => {
      const store = await makeStore();
      const { user } = await person(store);
      const other = await person(store);
      const own = await store.support.createThread({ thread: thread({ userId: user.id }), message: message() });
      const byMail = await store.support.createThread({ thread: thread({ requesterEmail: user.email.toUpperCase(), unverifiedSender: true }), message: message() });
      const kept = await store.support.createThread({ thread: thread({ requesterEmail: other.user.email }), message: message() });
      const keptAccount = await store.support.createThread({ thread: thread({ userId: other.user.id }), message: message() });
      const session = await store.sessions.create({ userId: user.id, tokenDigest: unique().padEnd(64, '0'), kind: 'cookie', at: at(0), idleExpiresAt: at(60), absoluteExpiresAt: at(60), userAgent: null });
      await store.users.requestClosure({ userId: user.id, at: at(0), deleteAfter: closureDeadline(at(0)), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = new Date(at(0).getTime() + GRACE_MS + 1000);
      await store.accountPurge.claim(user.id, due);
      await store.accountPurge.purge(user.id, due);
      expect(await store.support.getThread(own.thread.id)).toBeNull();
      expect(await store.support.getThread(byMail.thread.id)).toBeNull();
      expect(await store.support.messages(byMail.thread.id, { includeNotes: true })).toEqual([]);
      expect(await store.support.getThread(kept.thread.id)).not.toBeNull();
      expect(await store.support.getThread(keptAccount.thread.id)).not.toBeNull();
    });
  });
}
