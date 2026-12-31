import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EMPTY_SNAPSHOT, type RequestItem, type RequestReading } from '../../document-requests/records.js';
import type { LedgerStore } from '../ports.js';

/** MUT-2398 (ADR-774): document requests, their files and Makhzan's events, one contract for the memory store and Postgres. */
export function describeDocumentRequestsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name}: document requests (MUT-2398)`, () => {
    // Each test lives in its own hour of a year nothing else is dated in, so a shared queue hands out its rows first.
    const hour = () => {
      const base = Date.UTC(1972, 0, 1) + Math.floor(Math.random() * 300_000) * 60_000;
      return (minutes: number) => new Date(base + minutes * 1_000);
    };
    const profile = (store: LedgerStore, label = 'P') => store.organizations.create({ name: label, slug: `d-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }).then((o) => o.id);
    const item = (over: Partial<RequestItem> = {}): RequestItem => ({ id: randomUUID(), kind: 'UPLOAD', documentType: 'id_card', name: null, typeId: null, status: 'PENDING', submission: 0, rejectReason: null, problem: null, receivedAt: null, ...over });
    const reading = (makhzanId: string, version: number, items: RequestItem[], over: Partial<RequestReading> = {}): RequestReading => ({ makhzanId, status: 'IN_PROGRESS', version, dueOn: null, mailFailed: false, snapshot: { ...EMPTY_SNAPSHOT, items }, ...over });

    // Other tests leave rows due on a shared database: they are taken and put off until this one's own comes up, or none is due.
    async function takeFile(store: LedgerStore, when: Date, requestId: string, leaseMs = 60_000) {
      for (;;) {
        const take = await store.documentRequests.claimFile(when, leaseMs);
        if (!take || take.request.id === requestId) return take;
      }
    }
    async function takeEvent(store: LedgerStore, when: Date, id: string, leaseMs = 60_000) {
      for (;;) {
        const take = await store.documentRequests.claimEvent(when, leaseMs);
        if (!take || take.id === id) return take;
      }
    }

    async function request(store: LedgerStore, at: (n: number) => Date, over: { client?: string; office?: string; items?: RequestItem[]; reading?: Partial<RequestReading>; version?: number } = {}) {
      const [client, office] = [over.client ?? (await profile(store)), over.office ?? (await profile(store, 'Office'))];
      const [id, makhzanId] = [randomUUID(), randomUUID()];
      const started = await store.documentRequests.start({ id, organizationId: client, askingOrganizationId: office, byEmail: true, dueOn: '2026-12-31', createdByUserId: null, createdAt: at(0) });
      const items = over.items ?? [item()];
      const row = await store.documentRequests.applyReading({ id, askingOrganizationId: office, reading: reading(makhzanId, over.version ?? 1, items, over.reading), at: at(0) });
      return { client, office, id, makhzanId, items, started, row: row!.request };
    }

    it('starts once per id, is invisible until sent, and goes when the send is refused', async () => {
      const store = await makeStore();
      const at = hour();
      const [client, office] = [await profile(store), await profile(store)];
      const input = { id: randomUUID(), organizationId: client, askingOrganizationId: office, byEmail: false, dueOn: null, createdByUserId: randomUUID(), createdAt: at(1) };
      const row = await store.documentRequests.start(input);
      expect(row).toEqual({ ...input, makhzanId: null, status: 'SENDING', version: 0, mailFailed: false, snapshot: EMPTY_SNAPSHOT, readAt: null, declineSeenAt: null });
      expect(await store.documentRequests.start(input)).toEqual(row);
      expect(await store.documentRequests.start({ ...input, askingOrganizationId: randomUUID() })).toBeNull();
      expect(await store.documentRequests.listFor(client, office, 10)).toEqual([]);
      expect(await store.documentRequests.counts(office, [client], '2026-12-25')).toEqual([]);
      await store.documentRequests.abandon(client, input.id);
      expect(await store.documentRequests.get(client, office, input.id)).toBeNull();
      const sent = await request(store, at);
      await store.documentRequests.abandon(sent.client, sent.id);
      expect(await store.documentRequests.get(sent.client, sent.office, sent.id)).toEqual(sent.row);
    });

    it('keeps the newest version whatever order readings land in, and never another request’s', async () => {
      const store = await makeStore();
      const at = hour();
      const r = await request(store, at, { version: 5 });
      const apply = (version: number, over: Partial<RequestReading> = {}, office = r.office, makhzanId = r.makhzanId) => store.documentRequests.applyReading({ id: r.id, askingOrganizationId: office, reading: reading(makhzanId, version, r.items, over), at: at(9) });
      expect(await apply(4, { status: 'CANCELLED' })).toBeNull();
      expect(await apply(6, { status: 'CANCELLED', mailFailed: true })).toMatchObject({ request: { status: 'CANCELLED', version: 6, mailFailed: true, readAt: at(9) }, was: 'IN_PROGRESS', news: null });
      expect(await apply(7, {}, randomUUID())).toBeNull();
      expect(await apply(7, {}, r.office, randomUUID())).toBeNull();
      expect(await store.documentRequests.findByMakhzanId(r.office, r.makhzanId)).toMatchObject({ id: r.id, version: 6 });
      expect(await store.documentRequests.findByMakhzanId(r.client, r.makhzanId)).toBeNull();
      const races = await Promise.all([8, 12, 9, 11, 10].map((v) => apply(v)));
      expect(races.some((x) => x?.request.version === 12)).toBe(true);
      expect((await store.documentRequests.get(r.client, r.office, r.id))!.version).toBe(12);
    });

    it('says once what is news to the client, and a reading never clears it (MUT-2687)', async () => {
      const store = await makeStore();
      const at = hour();
      const [a, b] = [item({ status: 'SUBMITTED', submission: 1 }), item()];
      const r = await request(store, at, { items: [a, b] });
      expect(r.row.snapshot.told).toEqual({ what: 'ASKED', at: at(0).toISOString() });
      const apply = (version: number, items: RequestItem[], over: Partial<RequestReading['snapshot']> = {}, when = at(version)) =>
        store.documentRequests.applyReading({ id: r.id, askingOrganizationId: r.office, reading: reading(r.makhzanId, version, items, { snapshot: { ...EMPTY_SNAPSHOT, items, ...over } }), at: when });
      const back: RequestItem = { ...a, status: 'REJECTED', rejectReason: 'Blurred' };
      expect((await apply(2, [a, b]))?.news).toBeNull();
      const sentBack = (await Promise.all([apply(3, [back, b]), apply(3, [back, b])])).map((x) => x?.news ?? null);
      expect(sentBack.filter(Boolean)).toEqual(['SENT_BACK']);
      expect((await apply(4, [back, b]))?.news).toBeNull();
      // The same document, sent again and needed again.
      expect((await apply(5, [{ ...a, submission: 2 }, b]))?.news).toBeNull();
      expect((await apply(6, [{ ...back, submission: 2 }, b]))?.news).toBe('SENT_BACK');
      // It opened again by itself: the list says so, nobody is told.
      expect((await apply(7, [{ ...back, submission: 2 }, { ...b, status: 'REJECTED', submission: 1, problem: 'INFECTED' }]))?.news).toBeNull();
      const kept = [{ ...back, submission: 2 }, b];
      expect((await apply(8, kept, { remindedAt: at(8).toISOString() }))?.news).toBe('REMINDED');
      expect((await apply(9, kept, { remindedAt: at(9).toISOString() }))?.news).toBeNull();
      expect((await store.documentRequests.get(r.client, r.office, r.id))!.snapshot).toMatchObject({ told: { what: 'REMINDED', at: at(8).toISOString() }, appRemindedAt: at(8).toISOString(), remindedAt: at(9).toISOString() });
    });

    it('reminds in MTB3A once a day, and never a closed request or another office’s (MUT-2687)', async () => {
      const store = await makeStore();
      const at = hour();
      const r = await request(store, at);
      const remind = (when: Date, over: Partial<{ organizationId: string; askingOrganizationId: string }> = {}) => store.documentRequests.remindInApp({ id: r.id, organizationId: r.client, askingOrganizationId: r.office, at: when, ...over });
      expect(await remind(at(1), { organizationId: r.office })).toBeNull();
      expect(await remind(at(1), { askingOrganizationId: r.client })).toBeNull();
      expect((await Promise.all([remind(at(1)), remind(at(1))])).filter(Boolean)).toHaveLength(1);
      expect(await remind(at(24 * 3_600))).toBeNull();
      expect((await remind(at(24 * 3_600 + 1)))!.snapshot).toMatchObject({ told: { what: 'REMINDED' }, items: r.items });
      await store.documentRequests.applyReading({ id: r.id, askingOrganizationId: r.office, reading: reading(r.makhzanId, 9, r.items, { status: 'CANCELLED' }), at: at(200_000) });
      expect(await remind(at(300_000))).toBeNull();
    });

    it('MUT-2696: its first end is news to the office once, also for two readings at once', async () => {
      const store = await makeStore();
      const at = hour();
      const r = await request(store, at);
      const read = (status: RequestReading['status'], version: number) => store.documentRequests.applyReading({ id: r.id, askingOrganizationId: r.office, reading: reading(r.makhzanId, version, r.items, { status }), at: at(version) });
      expect((await read('IN_PROGRESS', 20))!.officeNews).toBeNull();
      expect((await Promise.all([read('COMPLETED', 21), read('COMPLETED', 21)])).map((k) => k!.officeNews).filter(Boolean)).toEqual(['ARRIVED']);
      expect((await read('IN_PROGRESS', 22))!.officeNews).toBeNull();
      expect((await read('COMPLETED', 23))!.officeNews).toBeNull();
      const last = (await read('DECLINED', 24))!;
      expect([last.officeNews, last.request.snapshot.officeTold]).toEqual([null, { what: 'ARRIVED', at: at(21).toISOString() }]);
      const other = await request(store, at);
      const kept = await store.documentRequests.applyReading({ id: other.id, askingOrganizationId: other.office, reading: reading(other.makhzanId, 20, other.items, { status: 'DECLINED' }), at: at(20) });
      expect(kept!.officeNews).toBe('DECLINED');
    });

    it('lists for the client by office: open ones, and those closed lately (MUT-2687)', async () => {
      const store = await makeStore();
      const at = hour();
      const client = await profile(store);
      const [one, two, other] = [await profile(store, 'One'), await profile(store, 'Two'), await profile(store, 'Other')];
      const open = await request(store, at, { client, office: one });
      const closed = await request(store, at, { client, office: two, reading: { status: 'COMPLETED' } });
      const elsewhere = await request(store, at, { client, office: other });
      await store.documentRequests.start({ id: randomUUID(), organizationId: client, askingOrganizationId: one, byEmail: true, dueOn: null, createdByUserId: null, createdAt: at(5) });
      const ids = async (offices: string[], since = at(0), limit = 10) => (await store.documentRequests.listForClient(client, offices, since, limit)).map((x) => x.id).sort();
      expect(await ids([one, two])).toEqual([open.id, closed.id].sort());
      expect(await ids([one, two], at(1))).toEqual([open.id]);
      expect(await ids([])).toEqual([]);
      expect(await ids([one, two, other], at(0), 1)).toHaveLength(1);
      expect(await store.documentRequests.listForClient(one, [one, two, other], at(0), 10)).toEqual([]);
      expect(await store.documentRequests.getForClient(client, elsewhere.id)).toEqual(elsewhere.row);
      expect(await store.documentRequests.getForClient(one, open.id)).toBeNull();
      const sending = randomUUID();
      await store.documentRequests.start({ id: sending, organizationId: client, askingOrganizationId: one, byEmail: true, dueOn: null, createdByUserId: null, createdAt: at(6) });
      expect(await store.documentRequests.getForClient(client, sending)).toBeNull();
    });

    it('wants one file per document and sending, and lets one go that is not held any more', async () => {
      const store = await makeStore();
      const at = hour();
      const [sent, waiting] = [item({ status: 'SUBMITTED', submission: 1 }), item()];
      const r = await request(store, at, { items: [sent, waiting] });
      const apply = (version: number, items: RequestItem[]) => store.documentRequests.applyReading({ id: r.id, askingOrganizationId: r.office, reading: reading(r.makhzanId, version, items), at: at(version) });
      await Promise.all([apply(2, [sent, waiting]), apply(2, [sent, waiting])]);
      const files = async () => (await store.documentRequests.filesOf(r.client, r.id)).map(({ file, attachment }) => [file.itemId, file.submission, file.state, attachment]);
      expect(await files()).toEqual([[sent.id, 1, 'WANTED', null]]);
      await apply(3, [{ ...sent, status: 'REJECTED' }, waiting]);
      expect(await files()).toEqual([[sent.id, 1, 'GONE', null]]);
      await apply(4, [{ ...sent, submission: 2 }, waiting]);
      expect(await files()).toEqual([[sent.id, 1, 'GONE', null], [sent.id, 2, 'WANTED', null]]);
      expect(await store.documentRequests.filesOf(r.office, r.id)).toEqual([]);
    });

    it('waits for the office from the file until it is opened, sent back or added, once for the whole office (MUT-2694)', async () => {
      const store = await makeStore();
      const at = hour();
      const [a, b] = [item({ status: 'SUBMITTED', submission: 1 }), item({ status: 'SUBMITTED', submission: 1 })];
      const r = await request(store, at, { items: [a, b] });
      const mine = [{ organizationId: r.client, askingOrganizationId: r.office }];
      const waits = async () => (await store.documentRequests.waitingForOffice(mine, 10)).map((x) => [x.request.id, x.toReview, x.toReviewSince]);
      const apply = (version: number, items: RequestItem[], over: Partial<RequestReading> = {}) => store.documentRequests.applyReading({ id: r.id, askingOrganizationId: r.office, reading: reading(r.makhzanId, version, items, over), at: at(version) });
      const store1 = async (when: Date) => {
        const { file } = (await takeFile(store, when, r.id))!;
        await store.documentRequests.storeFile({ id: file.id, tries: file.tries, filename: 'document.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${r.client}/document-requests/${file.id}`, generation: null, at: when });
        return file;
      };
      // Heard of, and not here yet.
      expect(await waits()).toEqual([]);
      const [one, two] = [await store1(at(1)), await store1(at(1))];
      expect(await waits()).toEqual([[r.id, 2, at(0)]]);
      expect(await store.documentRequests.waitingForOffice([], 10)).toEqual([]);
      expect(await store.documentRequests.waitingForOffice([{ organizationId: r.office, askingOrganizationId: r.client }, { organizationId: r.client, askingOrganizationId: r.client }], 10)).toEqual([]);
      const opened = async (id: string) => (await store.documentRequests.filesOf(r.client, r.id)).find((f) => f.file.id === id)!.file.firstOpenedAt;
      await store.documentRequests.markFileOpened({ organizationId: r.office, fileId: one.id, at: at(2) });
      expect(await opened(one.id)).toBeNull();
      await store.documentRequests.markFileOpened({ organizationId: r.client, fileId: one.id, at: at(3) });
      await store.documentRequests.markFileOpened({ organizationId: r.client, fileId: one.id, at: at(4) });
      expect(await opened(one.id)).toEqual(at(3));
      expect(await waits()).toEqual([[r.id, 1, at(0)]]);
      // The other is sent back without being opened; sent again, it is a new one to review.
      const [first, second] = one.itemId === a.id ? [a, b] : [b, a];
      await apply(5, [first, { ...second, status: 'REJECTED' }]);
      expect(await waits()).toEqual([]);
      await apply(6, [first, { ...second, submission: 2 }]);
      expect(await waits()).toEqual([]);
      const again = await store1(at(7));
      expect(again.id).not.toBe(two.id);
      expect(await waits()).toEqual([[r.id, 1, at(6)]]);
      const copy = randomUUID();
      const added = await store.documentRequests.addToPapers({ paperId: randomUUID(), organizationId: r.client, kind: 'owner_id', expectedPaperId: null, requestFileId: again.id, file: { id: copy, filename: 'owner_id.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${r.client}/business-papers/${copy}`, generation: null }, userId: null, requestId: null, at: at(8) });
      expect(added.kind).toBe('added');
      expect(await waits()).toEqual([]);
    });

    it('waits for the office when it is declined, until it is seen or this office asks again, and while an email did not arrive (MUT-2694)', async () => {
      const store = await makeStore();
      const at = hour();
      const [client, office, other] = [await profile(store), await profile(store, 'Office'), await profile(store, 'Other')];
      const waits = async (by = office, limit = 10) => (await store.documentRequests.waitingForOffice([{ organizationId: client, askingOrganizationId: by }], limit)).map((x) => x.request.id);
      const ask = (by: string, over: Partial<RequestReading>) => request(store, at, { client, office: by, reading: over });
      const no = await ask(office, { status: 'DECLINED' });
      const theirs = await ask(other, { status: 'DECLINED' });
      expect([await waits(), await waits(other)]).toEqual([[no.id], [theirs.id]]);
      await store.documentRequests.markDeclineSeen({ organizationId: client, askingOrganizationId: other, id: no.id, at: at(1) });
      expect(await waits()).toEqual([no.id]);
      await store.documentRequests.markDeclineSeen({ organizationId: client, askingOrganizationId: office, id: no.id, at: at(2) });
      await store.documentRequests.markDeclineSeen({ organizationId: client, askingOrganizationId: office, id: no.id, at: at(3) });
      expect(await waits()).toEqual([]);
      expect((await store.documentRequests.get(client, office, no.id))!.declineSeenAt).toEqual(at(2));

      const second = await ask(office, { status: 'DECLINED' });
      expect(await waits()).toEqual([second.id]);
      const asked = await ask(office, { status: 'PENDING', mailFailed: true });
      expect(await waits()).toEqual([asked.id]);
      expect(await waits(other)).toEqual([theirs.id]);
      // An open one has no decline to see.
      await store.documentRequests.markDeclineSeen({ organizationId: client, askingOrganizationId: office, id: asked.id, at: at(4) });
      expect((await store.documentRequests.get(client, office, asked.id))!.declineSeenAt).toBeNull();
      const apply = (version: number, over: Partial<RequestReading>) => store.documentRequests.applyReading({ id: asked.id, askingOrganizationId: office, reading: reading(asked.makhzanId, version, asked.items, over), at: at(version) });
      await apply(5, { status: 'PENDING', mailFailed: false });
      expect(await waits()).toEqual([]);
      await apply(6, { status: 'PENDING', mailFailed: true });
      expect(await waits()).toEqual([asked.id]);
      await apply(7, { status: 'CANCELLED', mailFailed: true });
      expect(await waits()).toEqual([]);
    });

    it('hands a file to one take at a time; only the take that holds it stores it, once', async () => {
      const store = await makeStore();
      const at = hour();
      const r = await request(store, at, { items: [item({ status: 'SUBMITTED', submission: 1 })] });
      const takes = await Promise.all([takeFile(store, at(0), r.id), takeFile(store, at(0), r.id)]);
      const [take, ...others] = takes.filter((t) => t !== null);
      expect(others).toEqual([]);
      expect(take).toMatchObject({ file: { tries: 1, state: 'WANTED' }, request: { id: r.id, makhzanId: r.makhzanId } });
      const id = take!.file.id;
      const save = (tries: number) => store.documentRequests.storeFile({ id, tries, filename: 'document.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${r.client}/document-requests/${id}`, generation: '7', at: at(70) });
      // Cut off: taken again once the lease is over, and the late first take saves nothing.
      expect((await takeFile(store, at(60), r.id))?.file).toMatchObject({ id, tries: 2 });
      expect(await save(1)).toBe(false);
      expect(await Promise.all([save(2), save(2)]).then((x) => x.sort())).toEqual([false, true]);
      expect(await store.documentRequests.filesOf(r.client, r.id)).toEqual([{ file: expect.objectContaining({ id, state: 'STORED' }), attachment: expect.objectContaining({ id, organizationId: r.client, kind: 'REQUESTED_DOCUMENT', status: 'READY', objectGeneration: '7' }) }]);
      // No other door to it.
      expect(await store.attachments.getById(r.client, id)).toBeNull();
      expect(await store.businessPapers.getFile(r.client, id)).toBeNull();
      await store.documentRequests.settleFile({ id, tries: 2, result: { state: 'FAILED' } });
      expect((await store.documentRequests.filesOf(r.client, r.id))[0]!.file.state).toBe('STORED');
    });

    it('puts a file off, or gives it up', async () => {
      const store = await makeStore();
      const at = hour();
      const r = await request(store, at, { items: [item({ status: 'SUBMITTED', submission: 1 })] });
      const first = (await takeFile(store, at(0), r.id))!;
      expect(first.request.id).toBe(r.id);
      await store.documentRequests.settleFile({ id: first.file.id, tries: 1, result: { retryAt: at(500) } });
      expect(await takeFile(store, at(499), r.id)).toBeNull();
      expect((await takeFile(store, at(500), r.id))?.file).toMatchObject({ id: first.file.id, tries: 2 });
      await store.documentRequests.settleFile({ id: first.file.id, tries: 2, result: { state: 'FAILED' } });
      expect(await takeFile(store, at(900), r.id)).toBeNull();
    });

    it('takes an event once and works it until it is done', async () => {
      const store = await makeStore();
      const at = hour();
      const event = { id: randomUUID(), type: 'document.sent', askingOrganizationId: randomUUID(), makhzanRequestId: randomUUID(), version: 3 };
      expect((await Promise.all([store.documentRequests.takeEvent(event, at(0)), store.documentRequests.takeEvent(event, at(0))])).sort()).toEqual([false, true]);
      const taken = await takeEvent(store, at(0), event.id);
      expect(taken).toEqual({ ...event, receivedAt: at(0), doneAt: null, tries: 1, nextTryAt: at(60) });
      expect(await takeEvent(store, at(59), event.id)).toBeNull();
      expect(await takeEvent(store, at(60), event.id)).toMatchObject({ id: event.id, tries: 2 });
      // The first run comes back late: its word no longer counts.
      await store.documentRequests.settleEvent({ id: event.id, tries: 1, result: { doneAt: at(61) } });
      await store.documentRequests.settleEvent({ id: event.id, tries: 2, result: { retryAt: at(70) } });
      expect(await takeEvent(store, at(70), event.id)).toMatchObject({ id: event.id, tries: 3 });
      await store.documentRequests.settleEvent({ id: event.id, tries: 3, result: { doneAt: at(71) } });
      expect(await takeEvent(store, at(200), event.id)).toBeNull();
      expect(await store.documentRequests.takeEvent(event, at(80))).toBe(false);
      expect(await store.documentRequests.pruneEvents(at(1))).toBeGreaterThanOrEqual(1);
      expect(await store.documentRequests.takeEvent(event, at(90))).toBe(true);
      await store.documentRequests.settleEvent({ id: event.id, tries: 0, result: { doneAt: at(91) } });
    });

    it('counts per client for one office only', async () => {
      const store = await makeStore();
      const at = hour();
      const [one, two, office] = [await profile(store), await profile(store), await profile(store)];
      const make = (client: string, over: Partial<RequestReading>, by = office) => request(store, at, { client, office: by, reading: over });
      await make(one, { status: 'PENDING', dueOn: '2026-12-24' });
      await make(one, { status: 'IN_PROGRESS', dueOn: '2026-12-25', mailFailed: true });
      await make(one, { status: 'COMPLETED', dueOn: '2026-12-01', mailFailed: true });
      await make(two, { status: 'DECLINED' });
      await make(two, { status: 'CANCELLED' });
      await make(two, { status: 'PENDING' }, await profile(store));
      const counts = new Map((await store.documentRequests.counts(office, [one, two], '2026-12-25')).map(({ organizationId, ...n }) => [organizationId, n]));
      expect(counts.get(one)).toEqual({ open: 2, overdue: 1, completed: 1, declined: 0, notDelivered: 1 });
      expect(counts.get(two)).toEqual({ open: 0, overdue: 0, completed: 0, declined: 1, notDelivered: 0 });
      expect(await store.documentRequests.counts(office, [two], '2026-12-25')).toHaveLength(1);
      expect(await store.documentRequests.counts(office, [], '2026-12-25')).toEqual([]);
      expect(await store.documentRequests.listFor(one, office, 2)).toHaveLength(2);
    });

    it('adds a copy to papers only over the paper that was named; two at once make one', async () => {
      const store = await makeStore();
      const at = hour();
      const r = await request(store, at, { items: [item({ status: 'SUBMITTED', submission: 1 })] });
      const { file } = (await takeFile(store, at(0), r.id))!;
      expect(file.requestId).toBe(r.id);
      const add = (expectedPaperId: string | null, n = 5) => {
        const id = randomUUID();
        return store.documentRequests.addToPapers({ paperId: randomUUID(), organizationId: r.client, kind: 'owner_id', expectedPaperId, requestFileId: file.id, file: { id, filename: 'owner_id.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${r.client}/business-papers/${id}`, generation: null }, userId: null, requestId: null, at: at(n) });
      };
      // Not stored yet: nothing to copy.
      expect(await add(null)).toEqual({ kind: 'changed' });
      await store.documentRequests.storeFile({ id: file.id, tries: 1, filename: 'document.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${r.client}/document-requests/${file.id}`, generation: null, at: at(1) });
      expect(await add(randomUUID())).toEqual({ kind: 'changed' });
      const results = await Promise.all([add(null), add(null), add(null)]);
      expect(results.map((x) => x.kind).sort()).toEqual(['added', 'changed', 'changed']);
      const first = (await store.businessPapers.current(r.client)).find((p) => p.kind === 'owner_id')!;
      expect((await store.documentRequests.filesOf(r.client, r.id))[0]!.file.paperId).toBe(first.id);
      expect(await store.businessPapers.fileOf(r.client, first.attachmentId)).toMatchObject({ status: 'READY', filename: 'owner_id.pdf' });
      expect(await add(null)).toEqual({ kind: 'changed' });
      expect(await add(first.id, 6)).toMatchObject({ kind: 'added', replaced: true });
      expect(await add(first.id, 7)).toEqual({ kind: 'changed' });
      expect((await store.businessPapers.current(r.client)).filter((p) => p.kind === 'owner_id')).toHaveLength(1);
      expect((await store.businessPapers.history(r.client, 'owner_id')).map((p) => p.id)).toEqual([first.id]);
    });

    it('tidies: creates nobody came back for, and requests of an office that is gone, with their files', async () => {
      const store = await makeStore();
      const at = hour();
      const client = await profile(store);
      const start = (office: string, n: number) => ({ id: randomUUID(), organizationId: client, askingOrganizationId: office, byEmail: true, dueOn: null, createdByUserId: null, createdAt: at(n) });
      const office = await profile(store);
      const [old, fresh] = [start(office, 0), start(office, 100)];
      await store.documentRequests.start(old);
      await store.documentRequests.start(fresh);
      expect(await store.documentRequests.dropUnsent(at(50))).toBeGreaterThanOrEqual(1);
      expect([await store.documentRequests.get(client, office, old.id), (await store.documentRequests.get(client, office, fresh.id))?.id]).toEqual([null, fresh.id]);

      const gone = await request(store, at, { client, office: randomUUID(), items: [item({ status: 'SUBMITTED', submission: 1 })] });
      const { file } = (await takeFile(store, at(0), gone.id))!;
      const storageKey = `org/${client}/document-requests/${file.id}`;
      await store.documentRequests.storeFile({ id: file.id, tries: 1, filename: 'document.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey, generation: null, at: at(1) });
      expect(await store.documentRequests.dropOrphans(at(2), 1_000)).toContain(storageKey);
      expect(await store.documentRequests.get(client, gone.office, gone.id)).toBeNull();
      expect((await store.documentRequests.get(client, office, fresh.id))?.id).toBe(fresh.id);
    });

    it('applies the office’s list to every copy, in the order the readings started', async () => {
      const store = await makeStore();
      const { businessPapers } = store;
      const [one, two, office] = [await profile(store), await profile(store), randomUUID()];
      const copy = (organizationId: string, libraryTypeId: string, kind: string, askingOrganizationId = office) => ({ id: randomUUID(), organizationId, kind, askingOrganizationId, libraryTypeId, name: 'Lease', removedAt: null, createdByUserId: null, createdAt: new Date('2026-12-24T10:00:00Z') });
      await businessPapers.saveType(copy(one, 'a', 'custom_00000000000a'), 20);
      await businessPapers.saveType(copy(two, 'a', 'custom_00000000000a'), 20);
      await businessPapers.saveType(copy(two, 'b', 'custom_00000000000b'), 20);
      await businessPapers.saveType(copy(two, 'a', 'custom_00000000000c', randomUUID()), 20);
      const names = async (id: string) => (await businessPapers.types(id)).map((t) => [t.libraryTypeId, t.name, t.removedAt !== null]);
      const at = new Date('2026-12-25T10:00:00Z');
      const apply = (ticket: number, types: Array<{ id: string; name: string; removed: boolean }>) => businessPapers.applyTypesReading({ askingOrganizationId: office, ticket, types, at });

      const [t1, t2] = [await businessPapers.openTypesReading(office), await businessPapers.openTypesReading(office)];
      expect(t2).toBeGreaterThan(t1);
      expect(await apply(t2, [{ id: 'a', name: 'Rent '.repeat(20), removed: false }])).toBe(true);
      expect(await names(one)).toEqual([['a', 'Rent '.repeat(12), false]]);
      // b is not listed: removed, and our copy of its name stays. Another office's type of the same id is untouched.
      expect(await names(two)).toEqual([['a', 'Rent '.repeat(12), false], ['b', 'Lease', true], ['a', 'Lease', false]]);
      expect(await apply(t1, [])).toBe(false);
      expect(await names(one)).toEqual([['a', 'Rent '.repeat(12), false]]);
      expect((await businessPapers.saveType(copy(one, 'a', 'custom_00000000000a'), 20, t1)).kind).toBe('stale');
      const t3 = await businessPapers.openTypesReading(office);
      expect((await businessPapers.saveType(copy(one, 'b', 'custom_00000000000b'), 20, t3)).kind).toBe('saved');
      expect(await apply(t2, [{ id: 'a', name: 'Lease', removed: false }])).toBe(false);
      expect(await apply(await businessPapers.openTypesReading(office), [{ id: 'a', name: 'Lease', removed: true }, { id: 'b', name: 'Lease', removed: false }])).toBe(true);
      expect(await names(two)).toEqual([['a', 'Lease', true], ['b', 'Lease', false], ['a', 'Lease', false]]);
      const tickets = await Promise.all(Array.from({ length: 5 }, () => businessPapers.openTypesReading(office)));
      expect(new Set(tickets).size).toBe(5);
    });
  });
}
