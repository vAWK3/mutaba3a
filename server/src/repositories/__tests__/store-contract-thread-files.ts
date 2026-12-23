import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ThreadFileUnavailable } from '../../support/records.js';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-1714 (ADR-508 amendment) contract: the file on a conversation message behaves the same in memory and on Postgres.
 * Start, complete (once), attach to a message in the writer's transaction (one per message, only the uploader's READY
 * unsent file of that thread), the files of a thread by message, the scan state machine over the table, and the unsent
 * files the daily prune reads. The Postgres store is shared with other suites, so each check reads only what it wrote
 * (a year of its own).
 */
export function describeThreadFileStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const year = 1900 + Math.floor(Math.random() * 45);
  const at = (minute: number) => new Date(Date.UTC(year, 4, 6, 8, minute));

  async function person(store: LedgerStore, displayName = 'Rana Haddad') {
    const { user, personalOrganization } = await store.users.create({ email: `f-${unique()}@thread-files.ps`, displayName, passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return { user, org: personalOrganization };
  }

  async function seed(store: LedgerStore) {
    const client = await person(store);
    const accountant = await person(store, 'Hadi Khatib');
    const thread = (await store.support.pairThread({ organizationId: client.org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(1) })).thread;
    const other = (await store.support.pairThread({ organizationId: (await person(store)).org.id, counterpartyUserId: accountant.user.id, locale: 'ar', channel: 'web', at: at(1) })).thread;
    return { client, accountant, thread, other };
  }

  const file = (threadId: string, organizationId: string, uploadedByUserId: string, minute = 2) => {
    const id = randomUUID();
    return { id, threadId, organizationId, uploadedByUserId, filename: 'scan.pdf', mimeType: 'application/pdf', sizeBytes: 1234, storageKey: `org/${organizationId}/thread-files/${id}`, at: at(minute) };
  };
  const send = (store: LedgerStore, threadId: string, writer: string, fileId?: string) =>
    store.support.appendConversationMessage({ threadId, message: { authorKind: 'person', authorUserId: writer, kind: 'message', body: fileId ? '' : 'Hello', draftUsed: false, authorName: null, sendId: null, createdAt: at(10) }, writerUserId: writer, fileId });

  describe(`${name} thread files (MUT-1714)`, () => {
    it('MUT-1999: a copied file starts READY and CLEAN with the source verdict, attaches to a message, and never waits for a scan', async () => {
      const store = await makeStore();
      const { client, thread } = await seed(store);
      const copied = await store.support.startThreadFile({ ...file(thread.id, client.org.id, client.user.id), copied: { generation: '4', scannedAt: at(1), scanEngine: 'clamav' } });
      expect(copied).toMatchObject({ status: 'READY', scanStatus: 'CLEAN', objectGeneration: '4', scannedAt: at(1), scanEngine: 'clamav', completedAt: at(2), scanQueuedAt: null });
      expect(await store.support.getThreadFile(copied.id)).toMatchObject({ status: 'READY', scanStatus: 'CLEAN', objectGeneration: '4' });
      const sent = await send(store, thread.id, client.user.id, copied.id);
      expect(sent).not.toBeNull();
      expect((await store.support.threadFilesOf(thread.id)).get(sent!.message.id)).toMatchObject({ id: copied.id, scanStatus: 'CLEAN' });
    });

    it('starts PENDING_UPLOAD, completes once to READY with the generation and the scan clock, and reads back', async () => {
      const store = await makeStore();
      const { client, thread } = await seed(store);
      const started = await store.support.startThreadFile(file(thread.id, client.org.id, client.user.id));
      expect(started).toMatchObject({ threadId: thread.id, messageId: null, status: 'PENDING_UPLOAD', scanStatus: 'PENDING', filename: 'scan.pdf', sizeBytes: 1234 });
      expect(await store.support.getThreadFile(started.id)).toMatchObject({ id: started.id, status: 'PENDING_UPLOAD' });
      expect(await store.support.getThreadFile(randomUUID())).toBeNull();

      expect(await store.support.completeThreadFile({ threadId: randomUUID(), id: started.id, generation: '7', at: at(3) })).toBeNull();
      const done = await store.support.completeThreadFile({ threadId: thread.id, id: started.id, generation: '7', at: at(3) });
      expect(done).toMatchObject({ status: 'READY', objectGeneration: '7', scanQueuedAt: at(3) });
      // A second complete changes nothing.
      expect(await store.support.completeThreadFile({ threadId: thread.id, id: started.id, generation: '9', at: at(4) })).toMatchObject({ status: 'READY', objectGeneration: '7', scanQueuedAt: at(3) });
    });

    it('a message takes the uploader’s READY unsent file of its thread, once, and the thread lists it by message', async () => {
      const store = await makeStore();
      const { client, accountant, thread, other } = await seed(store);
      const f = await store.support.startThreadFile(file(thread.id, client.org.id, client.user.id));
      // Not READY yet: refused, and nothing is written.
      await expect(send(store, thread.id, client.user.id, f.id)).rejects.toBeInstanceOf(ThreadFileUnavailable);
      expect((await store.support.messages(thread.id, { includeNotes: false })).length).toBe(0);
      await store.support.completeThreadFile({ threadId: thread.id, id: f.id, generation: '1', at: at(3) });
      // Someone else's file, or another thread's file: refused.
      await expect(send(store, thread.id, accountant.user.id, f.id)).rejects.toBeInstanceOf(ThreadFileUnavailable);
      await expect(send(store, other.id, client.user.id, f.id)).rejects.toBeInstanceOf(ThreadFileUnavailable);
      await expect(send(store, thread.id, client.user.id, randomUUID())).rejects.toBeInstanceOf(ThreadFileUnavailable);
      expect((await store.support.messages(thread.id, { includeNotes: false })).length).toBe(0);

      const sent = await send(store, thread.id, client.user.id, f.id);
      expect(sent).not.toBeNull();
      const files = await store.support.threadFilesOf(thread.id);
      expect([...files.keys()]).toEqual([sent!.message.id]);
      expect(files.get(sent!.message.id)).toMatchObject({ id: f.id, messageId: sent!.message.id });
      // One file per message and a file goes on one message only.
      await expect(send(store, thread.id, client.user.id, f.id)).rejects.toBeInstanceOf(ThreadFileUnavailable);
      expect((await store.support.messages(thread.id, { includeNotes: false })).length).toBe(1);
      expect((await store.support.threadFilesOf(other.id)).size).toBe(0);
    });

    it('the unsent files older than a cut-off are listed oldest first and deleted only while unsent', async () => {
      const store = await makeStore();
      const { client, thread } = await seed(store);
      const old = await store.support.startThreadFile(file(thread.id, client.org.id, client.user.id, 2));
      const young = await store.support.startThreadFile(file(thread.id, client.org.id, client.user.id, 50));
      const sentFile = await store.support.startThreadFile(file(thread.id, client.org.id, client.user.id, 3));
      await store.support.completeThreadFile({ threadId: thread.id, id: sentFile.id, generation: '1', at: at(4) });
      await send(store, thread.id, client.user.id, sentFile.id);

      const due = (await store.support.unsentThreadFilesBefore(at(30), 500)).filter((f) => f.threadId === thread.id);
      expect(due.map((f) => f.id)).toEqual([old.id]);
      expect(await store.support.deleteUnsentThreadFile(sentFile.id)).toBe(false);
      expect(await store.support.deleteUnsentThreadFile(old.id)).toBe(true);
      expect(await store.support.deleteUnsentThreadFile(old.id)).toBe(false);
      expect(await store.support.getThreadFile(old.id)).toBeNull();
      expect(await store.support.getThreadFile(young.id)).not.toBeNull();
      expect(await store.support.getThreadFile(sentFile.id)).not.toBeNull();
    });

    it('the scan sweep claims a READY file, pins its generation and writes the verdict; a PENDING_UPLOAD one is not claimed', async () => {
      const store = await makeStore();
      const { client, thread } = await seed(store);
      const pending = await store.support.startThreadFile(file(thread.id, client.org.id, client.user.id, 2));
      const ready = await store.support.startThreadFile(file(thread.id, client.org.id, client.user.id, 3));
      await store.support.completeThreadFile({ threadId: thread.id, id: ready.id, generation: '5', at: at(4) });
      // The shared Postgres store may hold other suites' rows (hundreds of pending receipts after a full run); drain
      // until this file's turn or the queue is empty, then check only ours.
      let claimed = null;
      while (!claimed) {
        const next = await store.scans.claimNext(at(5), 60_000);
        if (!next) break;
        if (next.id === ready.id) claimed = next;
      }
      expect(claimed).toMatchObject({ kind: 'thread_file', id: ready.id, organizationId: client.org.id, storageKey: ready.storageKey, objectGeneration: '5' });
      expect(await store.scans.applyVerdict(claimed!, '5', { verdict: 'INFECTED', engine: 'fake', signatures: ['Eicar'] }, at(6))).toBe(true);
      expect(await store.support.getThreadFile(ready.id)).toMatchObject({ scanStatus: 'INFECTED', scanEngine: 'fake' });
      // A verdict is written once.
      expect(await store.scans.applyVerdict(claimed!, '5', { verdict: 'CLEAN', engine: 'fake', signatures: [] }, at(7))).toBe(false);
      expect(await store.support.getThreadFile(pending.id)).toMatchObject({ status: 'PENDING_UPLOAD', scanStatus: 'PENDING', scanAttempts: 0 });
    });
  });
}
