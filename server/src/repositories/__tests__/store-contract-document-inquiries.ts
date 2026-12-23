import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { InquiryClosed, inquiryKey, type InquirySubject, type OpenInquiryInput } from '../../support/records.js';
import type { LedgerStore } from '../ports.js';

/** MUT-1563 (ADR-747) contract: questions about one record, in memory and on Postgres. */
export function describeDocumentInquiryStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const T0 = new Date('2026-11-06T09:00:00Z');
  const at = (minute: number) => new Date(T0.getTime() + minute * 60_000);
  const month = { monthFrom: new Date('2026-10-31T22:00:00Z'), monthTo: new Date('2026-11-30T22:00:00Z') };

  async function desk() {
    const store = await makeStore();
    const person = async (displayName: string) => {
      const u = randomUUID().slice(0, 12);
      return store.users.create({ email: `q-${u}@inquiries.ps`, displayName, passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `q-${u}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 });
    };
    const client = await person('Nour');
    const accountant = await person('Hadi Khatib');
    const subject: InquirySubject = { type: 'expense', id: randomUUID() };
    const input = (over: Partial<OpenInquiryInput> = {}, cap: number | null = null): OpenInquiryInput => ({
      organizationId: client.personalOrganization.id,
      accountantUserId: accountant.user.id,
      accountantName: 'Hadi Khatib',
      subject,
      label: { kind: 'expense', date: '2026-11-01', party: 'Delek', number: null, hasFile: false },
      reasons: ['missing_receipt'],
      body: '',
      locale: 'ar',
      channel: 'web',
      usage: { stamp: { subjectKey: `user:${accountant.user.id}`, plan: 'starter', door: 'PORTAL', actorUserId: accountant.user.id }, cap, ...month },
      at: T0,
      ...over,
    });
    const write = (threadId: string, authorKind: 'person' | 'accountant', minute: number) => {
      const by = authorKind === 'person' ? client.user.id : accountant.user.id;
      return store.support.appendConversationMessage({ threadId, message: { authorKind, authorUserId: by, kind: 'message', body: 'x', draftUsed: false, createdAt: at(minute) }, writerUserId: by });
    };
    const used = async () => (await store.usage.countersFor(`user:${accountant.user.id}`, ['2026-11'])).find((c) => c.meter === 'ACCT_MESSAGES')?.count ?? 0;
    return { store, client, accountant, subject, input, write, used, org: client.personalOrganization.id };
  }

  describe(`${name} document inquiries store (MUT-1563)`, () => {
    it('opens with its label, reasons and first message, read by the asker, and counts one', async () => {
      const d = await desk();
      const opened = await d.store.support.openInquiry(d.input({ body: 'Please' }));
      if (opened.kind !== 'opened') throw new Error(opened.kind);
      expect(opened.thread).toMatchObject({ kind: 'document_inquiry', subjectType: 'expense', subjectId: d.subject.id, reasons: ['missing_receipt'], subjectLabel: { party: 'Delek', hasFile: false }, closedAt: null, counterpartyUserId: d.accountant.user.id });
      expect(await d.store.support.getConversation(opened.thread.id)).toEqual(opened.thread);
      expect(await d.store.support.messages(opened.thread.id, { includeNotes: false })).toEqual([expect.objectContaining({ id: opened.message.id, body: 'Please', authorName: 'Hadi Khatib', reasons: ['missing_receipt'], answerCode: null })]);
      expect((await d.store.support.readsOf(d.accountant.user.id, [opened.thread.id])).get(opened.thread.id)).toEqual(T0);
      expect(await d.used()).toBe(1);
    });

    it('two asks at once about one record leave one open question, counted once', async () => {
      const d = await desk();
      const results = await Promise.all([d.store.support.openInquiry(d.input()), d.store.support.openInquiry(d.input())]);
      expect(results.map((r) => r.kind).sort()).toEqual(['exists', 'opened']);
      expect(await d.store.support.inquiriesOf(d.org, d.subject)).toHaveLength(1);
      expect(await d.used()).toBe(1);
    });

    it('at the cap nothing is written; two racing for the last one, one wins', async () => {
      const d = await desk();
      const other = (): InquirySubject => ({ type: 'expense', id: randomUUID() });
      const results = await Promise.all([d.store.support.openInquiry(d.input({ subject: other() }, 1)), d.store.support.openInquiry(d.input({ subject: other() }, 1))]);
      expect(results.map((r) => r.kind).sort()).toEqual(['opened', 'over_cap']);
      expect(results.find((r) => r.kind === 'over_cap')).toEqual({ kind: 'over_cap', used: 1, cap: 1 });
      expect(await d.store.support.listForProfile({ organizationId: d.org, kinds: ['document_inquiry'], limit: 10, after: null })).toHaveLength(1);
      expect(await d.used()).toBe(1);
    });

    it('closes once; a message then throws and writes nothing; the record can be asked about again', async () => {
      const d = await desk();
      const opened = await d.store.support.openInquiry(d.input());
      const id = opened.kind === 'opened' ? opened.thread.id : '';
      expect(await d.store.support.closeInquiry({ threadId: id, userId: d.accountant.user.id, at: at(5) })).toMatchObject({ closedAt: at(5), closedByUserId: d.accountant.user.id });
      expect(await d.store.support.closeInquiry({ threadId: id, userId: d.accountant.user.id, at: at(6) })).toBeNull();
      await expect(d.write(id, 'person', 7)).rejects.toBeInstanceOf(InquiryClosed);
      expect(await d.store.support.messages(id, { includeNotes: false })).toHaveLength(1);
      expect((await d.store.support.openInquiry(d.input({ at: at(8) }))).kind).toBe('opened');
      expect((await d.store.support.inquiriesOf(d.org, d.subject)).map((t) => t.closedAt === null)).toEqual([true, false]);
    });

    it('a page’s open questions, with who wrote last; reasons are a union; other profiles and closed ones are absent', async () => {
      const d = await desk();
      const opened = await d.store.support.openInquiry(d.input());
      const id = opened.kind === 'opened' ? opened.thread.id : '';
      const look = () => d.store.support.openInquiriesFor(d.org, [d.subject, { type: 'income_entry', id: d.subject.id }, { type: 'expense', id: randomUUID() }]);
      expect([...(await look())]).toEqual([[inquiryKey(d.subject), { threadId: id, state: 'open' }]]);
      await d.write(id, 'person', 1);
      expect((await look()).get(inquiryKey(d.subject))?.state).toBe('answered');
      await d.write(id, 'accountant', 2);
      expect((await look()).get(inquiryKey(d.subject))?.state).toBe('open');
      await d.store.support.addInquiryReasons(id, ['unclear_amount', 'missing_receipt']);
      expect((await d.store.support.getConversation(id))?.reasons).toEqual(['missing_receipt', 'unclear_amount']);
      expect((await d.store.support.openInquiriesFor(d.accountant.personalOrganization.id, [d.subject])).size).toBe(0);
      expect((await d.store.support.openInquiriesFor(d.org, [])).size).toBe(0);
      await d.store.support.closeInquiry({ threadId: id, userId: d.accountant.user.id, at: at(3) });
      expect((await look()).size).toBe(0);
    });

    it('lists and unread name it only by kind; answered or closed it waits for no owner', async () => {
      const d = await desk();
      const opened = await d.store.support.openInquiry(d.input());
      const id = opened.kind === 'opened' ? opened.thread.id : '';
      const inbox = (kinds?: Array<'accountant' | 'document_inquiry'>) => d.store.support.listForAccountant({ accountantUserId: d.accountant.user.id, organizationIds: [d.org], ...(kinds ? { kinds } : {}), limit: 10, after: null });
      expect(await inbox()).toEqual([]);
      expect((await inbox(['accountant', 'document_inquiry'])).map((r) => r.thread.id)).toEqual([id]);
      const waiting = () => d.store.support.unreadThreadsOf({ userId: d.client.user.id, organizationId: d.org, kinds: ['document_inquiry'], authorKinds: ['accountant'] });
      const count = (kinds?: Array<'document_inquiry'>) => d.store.support.unreadByProfile({ userId: d.client.user.id, organizationIds: [d.org], authorKinds: ['accountant'], ...(kinds ? { kinds } : {}) });
      expect((await waiting()).map((r) => r.threadId)).toEqual([id]);
      expect(await count()).toEqual([]);
      expect(await count(['document_inquiry'])).toEqual([{ organizationId: d.org, count: 1 }]);
      // A co-owner's answer: written by another person, so this owner never read the thread.
      await d.store.support.appendConversationMessage({ threadId: id, message: { authorKind: 'person', authorUserId: d.client.user.id, kind: 'message', body: 'x', draftUsed: false, createdAt: at(1) }, writerUserId: null });
      expect(await waiting()).toEqual([]);
      await d.write(id, 'accountant', 2);
      expect(await waiting()).toHaveLength(1);
      await d.store.support.closeInquiry({ threadId: id, userId: d.accountant.user.id, at: at(3) });
      expect(await waiting()).toEqual([]);
      expect(await count(['document_inquiry'])).toEqual([]);
    });
  });
}
