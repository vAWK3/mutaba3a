import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { COPY_LEASE_MS } from '../../business-papers/copies.js';
import { EMPTY_SNAPSHOT, type RequestItem } from '../../document-requests/records.js';
import type { LedgerStore } from '../ports.js';

/** MUT-2496 (ADR-822): what is owed to Makhzan of the business papers, one contract for the memory store and Postgres. */
export function describePaperCopiesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name}: copies of business papers (MUT-2496)`, () => {
    // Each test lives in its own hour of a year nothing else is dated in, so a shared queue hands out its rows first.
    const hour = () => {
      const base = Date.UTC(1971, 0, 1) + Math.floor(Math.random() * 300_000) * 60_000;
      return (minutes: number) => new Date(base + minutes * 1_000);
    };
    const SHA = 'a'.repeat(64);
    const business = async (store: LedgerStore, at: (n: number) => Date, on = true) => {
      const { id } = await store.organizations.create({ name: 'P', slug: `pc-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      if (on) await store.paperCopies.setSwitch({ organizationId: id, enabled: true, at: at(0), audit: [] });
      return id;
    };
    async function file(store: LedgerStore, organizationId: string, at: Date) {
      const id = randomUUID();
      await store.businessPapers.startFile({ id, organizationId, filename: 'secret-name.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${organizationId}/business-papers/${id}`, requestId: null, at });
      await store.businessPapers.completeFile(organizationId, id, at, '7');
      return id;
    }
    async function put(store: LedgerStore, organizationId: string, at: Date, kind = 'owner_id') {
      const id = randomUUID();
      const result = await store.businessPapers.put({ id, organizationId, kind, attachmentId: await file(store, organizationId, at), issuedOn: '2026-01-10', expiresOn: null, userId: null, at });
      expect(result.kind).toBe('put');
      return id;
    }
    const rows = async (store: LedgerStore, organizationId: string) =>
      Object.fromEntries((await store.paperCopies.papersOf(organizationId)).map((p) => [p.paperId, [p.state, p.revision, p.arrivedRevision]]));
    /** Other tests leave rows due on a shared database: they are taken and put off until this one's own comes up, or none is due. */
    async function take(store: LedgerStore, when: Date, organizationId: string, leaseMs = 60_000) {
      for (;;) {
        const task = await store.paperCopies.claimCopy(when, leaseMs);
        if (!task || task.organizationId === organizationId) return task;
      }
    }
    async function takeErasure(store: LedgerStore, when: Date, organizationId: string) {
      for (;;) {
        const task = await store.paperCopies.claimErasure(when, 60_000);
        if (!task || task.organizationId === organizationId) return task;
      }
    }

    it('each change of a paper leaves one row due, a revision up; the paper it replaces is due too', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at);
      const first = await put(store, org, at(1));
      expect(await rows(store, org)).toEqual({ [first]: ['current', 1, null] });
      await store.businessPapers.patch({ organizationId: org, kind: 'owner_id', expiresOn: '2030-01-09', at: at(2) });
      expect(await rows(store, org)).toEqual({ [first]: ['current', 2, null] });
      await store.businessPapers.remove({ organizationId: org, kind: 'owner_id', at: at(3) });
      expect(await rows(store, org)).toEqual({ [first]: ['removed', 3, null] });
      await store.businessPapers.restore({ organizationId: org, kind: 'owner_id', since: at(0), at: at(4) });
      expect(await rows(store, org)).toEqual({ [first]: ['current', 4, null] });
      const second = await put(store, org, at(5));
      expect(await rows(store, org)).toEqual({ [first]: ['replaced', 5, null], [second]: ['current', 1, null] });
      const due = [await take(store, at(5), org), await take(store, at(5), org), await take(store, at(5), org)];
      expect(due.map((d) => d && [d.paperId, d.revision, d.erase]).sort()).toEqual([[first, 5, false], [second, 1, false], null].sort());
    });

    it('a change that saves nothing owes nothing', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at);
      expect((await store.businessPapers.put({ id: randomUUID(), organizationId: org, kind: 'owner_id', attachmentId: randomUUID(), issuedOn: null, expiresOn: null, userId: null, at: at(1) })).kind).toBe('file_not_found');
      expect(await store.businessPapers.patch({ organizationId: org, kind: 'owner_id', expiresOn: null, at: at(1) })).toBeNull();
      expect(await store.businessPapers.remove({ organizationId: org, kind: 'owner_id', at: at(1) })).toBeNull();
      const paper = await put(store, org, at(2));
      expect((await store.businessPapers.restore({ organizationId: org, kind: 'owner_id', since: at(0), at: at(3) })).kind).toBe('conflict');
      expect(await rows(store, org)).toEqual({ [paper]: ['current', 1, null] });
    });

    it('two changes at once both count', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at);
      const paper = await put(store, org, at(1));
      await Promise.all([1, 2, 3, 4].map((n) => store.businessPapers.patch({ organizationId: org, kind: 'owner_id', expiresOn: `2030-01-0${n}`, at: at(2) })));
      expect(await rows(store, org)).toEqual({ [paper]: ['current', 5, null] });
      const task = await take(store, at(2), org);
      const [paperNow, sent] = [await store.businessPapers.getById(org, paper), await store.paperCopies.toCopy(paper)];
      expect([task!.revision, sent!.revision, sent!.expiresOn]).toEqual([5, 5, paperNow!.expiresOn]);
    });

    it('says what to send, with a custom type’s name, and a new name is a change', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at);
      const office = await business(store, at, false);
      const type = { id: randomUUID(), organizationId: org, kind: 'custom_0123456789ab', askingOrganizationId: office, libraryTypeId: randomUUID(), name: 'Lease', removedAt: null, createdByUserId: null, createdAt: at(0) };
      await store.businessPapers.saveType(type, 20);
      const paper = await put(store, org, at(1), type.kind);
      const attachment = (await store.businessPapers.getById(org, paper))!.attachmentId;
      expect(await store.paperCopies.toCopy(paper)).toEqual({
        organizationId: org, paperId: paper, revision: 1, kind: type.kind, name: 'Lease', issuedOn: '2026-01-10', expiresOn: null, state: 'current', sha256: null, errorCode: null,
        file: { storageKey: `org/${org}/business-papers/${attachment}`, generation: '7', scanStatus: 'PENDING' },
      });
      const ticket = await store.businessPapers.openTypesReading(office);
      await store.businessPapers.applyTypesReading({ askingOrganizationId: office, ticket, types: [{ id: type.libraryTypeId, name: 'Tenancy', removed: false }], at: at(3) });
      expect(await store.paperCopies.toCopy(paper)).toMatchObject({ revision: 2, name: 'Tenancy' });
      await store.businessPapers.applyTypesReading({ askingOrganizationId: office, ticket: await store.businessPapers.openTypesReading(office), types: [{ id: type.libraryTypeId, name: 'Tenancy', removed: true }], at: at(4) });
      expect(await store.paperCopies.toCopy(paper)).toMatchObject({ revision: 2 });
      expect(await store.paperCopies.toCopy(randomUUID())).toBeNull();
    });

    it('a paper added from a document request is due, with the one it replaces', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at);
      const office = await business(store, at, false);
      const before = await put(store, org, at(1));
      const item: RequestItem = { id: randomUUID(), kind: 'UPLOAD', documentType: 'id_card', name: null, typeId: null, status: 'SUBMITTED', submission: 1, rejectReason: null, problem: null } as RequestItem;
      const id = randomUUID();
      await store.documentRequests.start({ id, organizationId: org, askingOrganizationId: office, byEmail: true, dueOn: null, createdByUserId: null, createdAt: at(1) });
      await store.documentRequests.applyReading({ id, askingOrganizationId: office, reading: { makhzanId: randomUUID(), status: 'COMPLETED', version: 1, dueOn: null, mailFailed: false, snapshot: { ...EMPTY_SNAPSHOT, items: [item] } }, at: at(1) });
      const held = (await store.documentRequests.filesOf(org, id))[0]!.file;
      for (;;) {
        const claimed = await store.documentRequests.claimFile(at(2), 60_000);
        if (!claimed) throw new Error('the file never came up');
        if (claimed.file.id !== held.id) continue;
        expect(await store.documentRequests.storeFile({ id: held.id, tries: claimed.file.tries, filename: 'document.pdf', mimeType: 'application/pdf', sizeBytes: 3, storageKey: `k/${held.id}`, generation: null, at: at(2) })).toBeTruthy();
        break;
      }
      const add = (paperId: string, expectedPaperId: string | null) =>
        store.documentRequests.addToPapers({ paperId, organizationId: org, kind: 'owner_id', expectedPaperId, requestFileId: held.id, file: { id: randomUUID(), filename: 'owner_id.pdf', mimeType: 'application/pdf', sizeBytes: 3, storageKey: `k/${randomUUID()}`, generation: null }, requestId: null, userId: null, at: at(3) } as Parameters<typeof store.documentRequests.addToPapers>[0]);
      expect((await add(randomUUID(), null)).kind).toBe('changed');
      expect(await rows(store, org)).toEqual({ [before]: ['current', 1, null] });
      const paper = randomUUID();
      expect((await add(paper, before)).kind).toBe('added');
      expect(await rows(store, org)).toEqual({ [before]: ['replaced', 2, null], [paper]: ['current', 1, null] });
    });

    it('off: nothing new is owed or sent, a change is still counted, and on again it goes', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at, false);
      expect(await store.paperCopies.switchOf(org)).toBeNull();
      const old = await put(store, org, at(1));
      expect(await rows(store, org)).toEqual({ [old]: ['current', null, null] });
      // On: what was there is not queued by itself.
      await store.paperCopies.setSwitch({ organizationId: org, enabled: true, at: at(2), audit: [] });
      expect(await store.paperCopies.switchOf(org)).toEqual(at(2));
      expect(await rows(store, org)).toEqual({ [old]: ['current', null, null] });
      const paper = await put(store, org, at(3), 'books_approval');
      await store.paperCopies.setSwitch({ organizationId: org, enabled: false, at: at(4), audit: [] });
      await store.businessPapers.patch({ organizationId: org, kind: 'books_approval', expiresOn: '2030-01-09', at: at(5) });
      await put(store, org, at(5), 'business_licence');
      expect(await take(store, at(6), org)).toBeNull();
      expect((await rows(store, org))[paper]).toEqual(['current', 2, null]);
      await store.paperCopies.setSwitch({ organizationId: org, enabled: true, at: at(7), audit: [] });
      expect(await take(store, at(7), org)).toMatchObject({ paperId: paper, revision: 2 });
      expect(await take(store, at(7), org)).toBeNull();
      expect(await store.paperCopies.setSwitch({ organizationId: randomUUID(), enabled: true, at: at(7), audit: [] })).toBe(false);
    });

    it('a row is taken once, comes back when its time is up, and only what was sent counts as arrived', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at);
      const paper = await put(store, org, at(1));
      const [a, b] = await Promise.all([take(store, at(1), org), take(store, at(1), org)]);
      const first = (a ?? b)!;
      expect([a, b].filter(Boolean)).toHaveLength(1);
      expect(first).toEqual({ paperId: paper, organizationId: org, revision: 1, tries: 1, erase: false });
      const again = (await take(store, at(62), org))!;
      expect(again.tries).toBe(2);
      // The late one of the two says nothing any more.
      await store.paperCopies.settleCopy({ ...first, at: at(63), result: { retryAt: at(900), code: 'CHECKING' } });
      expect(await store.paperCopies.toCopy(paper)).toMatchObject({ errorCode: null });
      await store.paperCopies.settleCopy({ ...again, at: at(63), result: { retryAt: at(90), code: 'CHECKING', sha256: SHA } });
      expect(await store.paperCopies.toCopy(paper)).toMatchObject({ errorCode: 'CHECKING', sha256: SHA });
      expect(await take(store, at(89), org)).toBeNull();
      const third = (await take(store, at(90), org))!;
      // Changed while on its way: the newer one is still owed, and at once.
      await store.businessPapers.patch({ organizationId: org, kind: 'owner_id', issuedOn: null, at: at(91) });
      await store.paperCopies.settleCopy({ ...third, at: at(92), result: { arrived: SHA } });
      expect(await rows(store, org)).toEqual({ [paper]: ['current', 2, 1] });
      const newer = (await take(store, at(92), org))!;
      expect(newer.revision).toBe(2);
      await store.paperCopies.settleCopy({ ...newer, at: at(93), result: { arrived: SHA } });
      // The older answer, late, doesn't take it back.
      await store.paperCopies.settleCopy({ ...third, at: at(94), result: { arrived: SHA } });
      expect(await rows(store, org)).toEqual({ [paper]: ['current', 2, 2] });
      expect(await store.paperCopies.toCopy(paper)).toMatchObject({ sha256: SHA, errorCode: null });
      expect(await take(store, at(9_999), org)).toBeNull();
    });

    it('stops at an infected file until the paper changes, and can take a revision above Makhzan’s', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at);
      const paper = await put(store, org, at(1));
      await store.paperCopies.settleCopy({ ...(await take(store, at(1), org))!, at: at(2), result: { stopped: 'INFECTED' } });
      expect(await take(store, at(9_999), org)).toBeNull();
      expect(await store.paperCopies.overview()).toEqual(expect.arrayContaining([{ organizationId: org, on: true, wanted: 1, arrived: 0, waiting: 0, failed: 1, erasing: 0, codes: { INFECTED: 1 } }]));
      await store.businessPapers.remove({ organizationId: org, kind: 'owner_id', at: at(3) });
      const task = (await take(store, at(3), org))!;
      expect(await store.paperCopies.toCopy(paper)).toMatchObject({ errorCode: 'INFECTED', state: 'removed' });
      await store.paperCopies.settleCopy({ ...task, at: at(4), result: { revise: 9 } });
      expect(await take(store, at(4), org)).toMatchObject({ paperId: paper, revision: 9 });
    });

    it('a paper deleted for good stays owed as an erasure until it is confirmed, switch or not', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at);
      const paper = await put(store, org, at(1));
      const never = await business(store, at, false);
      await put(store, never, at(1));
      for (const organizationId of [org, never]) await store.businessPapers.remove({ organizationId, kind: 'owner_id', at: at(2) });
      await store.paperCopies.setSwitch({ organizationId: org, enabled: false, at: at(3), audit: [] });
      await store.businessPapers.purgeOld(at(4), at(5));
      expect(await store.paperCopies.toCopy(paper)).toBeNull();
      expect(await store.paperCopies.papersOf(org)).toEqual([]);
      const task = (await take(store, at(5), org))!;
      expect(task).toMatchObject({ paperId: paper, erase: true });
      expect(await take(store, at(5), never)).toBeNull();
      await store.paperCopies.settleCopy({ ...task, at: at(6), result: { retryAt: at(70), code: 'UNAVAILABLE' } });
      expect(await store.paperCopies.overview()).toEqual(expect.arrayContaining([{ organizationId: org, on: false, wanted: 0, arrived: 0, waiting: 0, failed: 0, erasing: 1, codes: { UNAVAILABLE: 1 } }]));
      // The answer of a sending that was on its way settles nothing here.
      await store.paperCopies.settleCopy({ ...task, erase: false, at: at(7), result: { arrived: SHA } });
      const back = (await take(store, at(70), org))!;
      expect(back.erase).toBe(true);
      await store.paperCopies.settleCopy({ ...back, at: at(71), result: 'erased' });
      expect(await take(store, at(9_999), org)).toBeNull();
      expect((await store.paperCopies.overview()).some((o) => o.organizationId === org)).toBe(false);
    });

    it('queues what a business already has, once, and again only what is named', async () => {
      const store = await makeStore();
      const at = hour();
      const org = await business(store, at, false);
      const [old, now] = [await put(store, org, at(1)), await put(store, org, at(2))];
      const other = await business(store, at, false);
      const theirs = await put(store, other, at(1));
      await store.paperCopies.setSwitch({ organizationId: org, enabled: true, at: at(3), audit: [] });
      expect(await store.paperCopies.queue(org, at(4))).toBe(2);
      expect(await store.paperCopies.queue(org, at(5))).toBe(0);
      expect(await rows(store, org)).toEqual({ [old]: ['replaced', 1, null], [now]: ['current', 1, null] });
      await store.paperCopies.settleCopy({ ...(await take(store, at(5), org))!, at: at(5), result: { arrived: SHA } });
      await store.paperCopies.settleCopy({ ...(await take(store, at(5), org))!, at: at(5), result: { arrived: SHA } });
      expect(await store.paperCopies.again(org, [now, theirs], at(6))).toBe(1);
      expect(await rows(store, org)).toEqual({ [old]: ['replaced', 1, 1], [now]: ['current', 2, null] });
      // Its bytes too: what Makhzan had was not right.
      expect(await store.paperCopies.toCopy(now)).toMatchObject({ sha256: null });
      expect(await rows(store, other)).toEqual({ [theirs]: ['current', null, null] });
    });

    it('a deleted business leaves an erasure of its files and of the requests it asked for, and nothing else', async () => {
      const store = await makeStore();
      const at = hour();
      const { user } = await store.users.create({ email: `${randomUUID()}@studio.ps`, displayName: 'R', passwordHash: null, locale: 'en', personal: { name: 'Personal', slug: `p-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      const made = await store.organizations.createOwned(user.id, { name: 'Office', slug: `o-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(0) }, 10, { actorId: user.id, requestId: null });
      if (made.kind !== 'created') throw new Error(made.kind);
      const org = made.organization.id;
      await store.paperCopies.setSwitch({ organizationId: org, enabled: true, at: at(0), audit: [] });
      await put(store, org, at(1));
      const client = await business(store, at, false);
      const [id, makhzanId] = [randomUUID(), randomUUID()];
      await store.documentRequests.start({ id, organizationId: client, askingOrganizationId: org, byEmail: true, dueOn: null, createdByUserId: null, createdAt: at(1) });
      await store.documentRequests.applyReading({ id, askingOrganizationId: org, reading: { makhzanId, status: 'PENDING', version: 1, dueOn: null, mailFailed: false, snapshot: EMPTY_SNAPSHOT }, at: at(1) });
      // Another office's request about the business that goes is that office's.
      const [about, office] = [randomUUID(), await business(store, at, false)];
      await store.documentRequests.start({ id: about, organizationId: org, askingOrganizationId: office, byEmail: true, dueOn: null, createdByUserId: null, createdAt: at(1) });
      await store.documentRequests.applyReading({ id: about, askingOrganizationId: office, reading: { makhzanId: randomUUID(), status: 'PENDING', version: 1, dueOn: null, mailFailed: false, snapshot: EMPTY_SNAPSHOT }, at: at(1) });

      const session = await store.sessions.create({ userId: user.id, tokenDigest: `${randomUUID()}${randomUUID()}`.replace(/-/g, ''), kind: 'cookie', at: at(2), idleExpiresAt: at(3), absoluteExpiresAt: at(3), userAgent: null });
      await store.users.requestClosure({ userId: user.id, at: at(2), deleteAfter: at(3), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const purgedAt = new Date(at(0).getTime() + 90 * 86_400_000);
      expect(await store.accountPurge.claim(user.id, purgedAt)).not.toBeNull();
      expect((await store.accountPurge.purge(user.id, purgedAt))!.deleteProfileIds).toContain(org);

      expect(await take(store, purgedAt, org)).toBeNull();
      // A copy may still be on its way: erased only once it has landed.
      expect(await takeErasure(store, new Date(purgedAt.getTime() + COPY_LEASE_MS - 1), org)).toBeNull();
      const much = new Date(purgedAt.getTime() + COPY_LEASE_MS);
      const got = [await takeErasure(store, much, org), await takeErasure(store, much, org), await takeErasure(store, much, org)];
      expect(got.filter(Boolean).map((e) => [e!.id, e!.makhzanRequestId]).sort()).toEqual([[org, null], [makhzanId, makhzanId]].sort());
      expect(await takeErasure(store, much, office)).toBeNull();
      const whole = got.find((e) => e?.id === org)!;
      expect(await store.paperCopies.erasuresWaiting()).toMatchObject({ waiting: expect.any(Number) });
      await store.paperCopies.settleErasure({ id: whole.id, tries: whole.tries, result: { retryAt: new Date(much.getTime() + 120_000), code: 'UNAVAILABLE' } });
      expect(await takeErasure(store, new Date(much.getTime() + 30_000), org)).toBeNull();
      const later = new Date(much.getTime() + 120_000);
      const both = [await takeErasure(store, later, org), await takeErasure(store, later, org)];
      for (const e of both) await store.paperCopies.settleErasure({ id: e!.id, tries: e!.tries, result: 'done' });
      expect(await takeErasure(store, new Date(much.getTime() + 9e9), org)).toBeNull();
    });
  });
}
