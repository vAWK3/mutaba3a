import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MAX_LISTS, type BatchClientRecord, type BatchRecord, type RequestListRecord } from '../../document-requests/batches.js';
import { EMPTY_SNAPSHOT } from '../../document-requests/records.js';
import type { LedgerStore } from '../ports.js';

/** MUT-2689 (ADR-802): saved document lists and batches, one contract for the memory store and Postgres. */
export function describeDocumentRequestBatchesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name}: document lists and batches (MUT-2689)`, () => {
    const T = new Date('2026-11-06T09:00:00Z');
    const at = (minutes: number) => new Date(T.getTime() + minutes * 60_000);
    const profile = (store: LedgerStore, label = 'P') => store.organizations.create({ name: label, slug: `b-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }).then((o) => o.id);
    const DOCUMENTS = [{ documentType: 'id_card', typeId: null, name: null }];
    const list = (organizationId: string, name: string): RequestListRecord => ({ id: randomUUID(), organizationId, name, documents: DOCUMENTS, createdByUserId: randomUUID(), createdAt: T, updatedAt: T });

    async function batchOf(store: LedgerStore, office: string, clients: string[], createdAt = T) {
      const batch: BatchRecord = { id: randomUUID(), organizationId: office, name: null, documents: DOCUMENTS, dueOn: null, heldReason: null, createdByUserId: randomUUID(), createdAt };
      const rows = clients.map((organizationId, position): BatchClientRecord => ({ batchId: batch.id, organizationId, position, language: 'ar', state: 'WAITING', reason: null, requestId: randomUUID(), userId: batch.createdByUserId }));
      expect(await store.documentRequestBatches.create(batch, rows)).toEqual(batch);
      return { batch, rows };
    }

    it('keeps one list a name in an office, spaces and case aside, and MAX_LISTS of them', async () => {
      const store = await makeStore();
      const { documentRequestBatches: batches } = store;
      const [office, other] = [await profile(store), await profile(store)];
      const first = list(office, 'Yearly');
      expect(await batches.createList(first)).toEqual({ kind: 'saved', list: first });
      expect(await batches.createList(first)).toEqual({ kind: 'saved', list: first });
      expect(await batches.createList(list(office, 'YEARLY'))).toEqual({ kind: 'taken' });
      expect((await batches.createList(list(other, 'yearly'))).kind).toBe('saved');
      const second = list(office, 'A client');
      await batches.createList(second);
      expect((await batches.listsOf(office)).map((l) => l.name)).toEqual(['A client', 'Yearly']);
      expect(await batches.updateList(office, second.id, { name: 'yearly ' }, at(1))).toEqual({ kind: 'taken' });
      expect(await batches.updateList(other, second.id, { name: 'Mine' }, at(1))).toEqual({ kind: 'missing' });
      expect(await batches.updateList(office, second.id, { name: 'a CLIENT' }, at(1))).toEqual({ kind: 'saved', list: { ...second, name: 'a CLIENT', updatedAt: at(1) } });
      expect(await batches.getList(other, first.id)).toBeNull();
      expect([await batches.deleteList(other, first.id), await batches.deleteList(office, first.id), await batches.deleteList(office, first.id)]).toEqual([false, true, false]);
      for (let i = 1; i < MAX_LISTS; i++) await batches.createList(list(office, `List ${i}`));
      expect(await batches.createList(list(office, 'One more'))).toEqual({ kind: 'full' });
    });

    it('makes a batch once with its clients, hands them out in order and settles each once', async () => {
      const store = await makeStore();
      const { documentRequestBatches: batches } = store;
      const [office, a, b] = [await profile(store), await profile(store), await profile(store)];
      const { batch, rows } = await batchOf(store, office, [a, b]);
      expect(await batches.create({ ...batch, name: 'Other' }, [])).toEqual(batch);
      expect(await batches.create({ ...batch, organizationId: a }, [])).toBeNull();
      expect(await batches.clientsOf(office, batch.id)).toEqual(rows);
      expect([await batches.clientsOf(a, batch.id), await batches.get(a, batch.id)]).toEqual([[], null]);
      expect(await batches.nextWaiting(batch.id)).toEqual(rows[0]);
      expect([await batches.settle(batch.id, a, { state: 'ASKED' }), await batches.settle(batch.id, a, { state: 'NOT_SENT', reason: 'REFUSED' })]).toEqual([true, false]);
      expect(await batches.nextWaiting(batch.id)).toEqual(rows[1]);
      await batches.settle(batch.id, b, { state: 'NOT_SENT', reason: 'REFUSED' });
      expect(await batches.nextWaiting(batch.id)).toBeNull();
      await batches.hold(batch.id, 'MONTHLY_LIMIT');
      expect((await batches.get(office, batch.id))!.heldReason).toBe('MONTHLY_LIMIT');
      const who = randomUUID();
      expect(await batches.again(a, batch.id, [a, b], who)).toBe(0);
      expect(await batches.again(office, batch.id, [a, b], who)).toBe(1);
      expect((await batches.get(office, batch.id))!.heldReason).toBeNull();
      expect((await batches.clientsOf(office, batch.id)).map((r) => [r.state, r.reason, r.userId])).toEqual([['ASKED', null, batch.createdByUserId], ['WAITING', null, who]]);
    });

    it('lists an office’s batches that hold one of the clients, newest first, a page at a time', async () => {
      const store = await makeStore();
      const { documentRequestBatches: batches } = store;
      const [office, other, a, b] = [await profile(store), await profile(store), await profile(store), await profile(store)];
      const first = (await batchOf(store, office, [a, b], at(1))).batch;
      const second = (await batchOf(store, office, [b], at(2))).batch;
      await batchOf(store, other, [a], at(3));
      const ids = async (clients: string[], before: BatchRecord | null = null, limit = 10) => (await batches.list(office, clients, { before, limit })).map((r) => r.id);
      expect(await ids([a, b])).toEqual([second.id, first.id]);
      expect(await ids([a])).toEqual([first.id]);
      expect(await ids([])).toEqual([]);
      expect(await ids([a, b], null, 1)).toEqual([second.id]);
      expect(await ids([a, b], second)).toEqual([first.id]);
    });

    it('finds the office’s requests by id and the open ones by client', async () => {
      const store = await makeStore();
      const { documentRequestBatches: batches } = store;
      const [office, other, a] = [await profile(store), await profile(store), await profile(store)];
      const request = async (askingOrganizationId: string, status: 'PENDING' | 'COMPLETED' | null) => {
        const id = randomUUID();
        await store.documentRequests.start({ id, organizationId: a, askingOrganizationId, byEmail: true, dueOn: null, createdByUserId: null, createdAt: T });
        if (status) await store.documentRequests.applyReading({ id, askingOrganizationId, reading: { makhzanId: randomUUID(), status, version: 1, dueOn: null, mailFailed: false, snapshot: EMPTY_SNAPSHOT }, at: T });
        return id;
      };
      const [open, done, sending, theirs] = [await request(office, 'PENDING'), await request(office, 'COMPLETED'), await request(office, null), await request(other, 'PENDING')];
      expect((await batches.requestsOf(office, [open, done, sending, theirs])).map((r) => r.id).sort()).toEqual([open, done].sort());
      expect((await batches.openRequests(office, [a])).map((r) => r.id)).toEqual([open]);
      expect(await batches.openRequests(office, [])).toEqual([]);
    });
  });
}
