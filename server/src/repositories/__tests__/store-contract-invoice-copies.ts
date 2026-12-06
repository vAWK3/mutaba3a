import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PLAN_LIMITS } from '../../billing/plans.js';
import { newCopiesLocalPart } from '../../income-invoices/copies-address.js';
import { usageMonthOf } from '../../usage/month.js';
import type { InvoiceCopyFile, LedgerStore, UsageStamp } from '../ports.js';

/**
 * MUT-1297 (epic MUT-1294, ADR-458) storage contract: a profile's copies address (one live, on/off, replace), the
 * emails it received (one filing row per message per address, all-or-nothing filing under the scan cap, the
 * no-attachment item, holds, upkeep, Recent emails), and what the inbox's items gained (the read number, the same
 * number lookup, the duplicate close, the bytes the profile holds). Run against the memory store and Postgres.
 */
export function describeLedgerStoreInvoiceCopiesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 6, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const MINUTE = 60_000;
  const DAY = 24 * 60 * MINUTE;
  const sha = () => `${unique()}${unique()}${unique()}`.padEnd(64, '0').slice(0, 64);

  async function world(store: LedgerStore) {
    const org = await store.organizations.create({ name: 'Shop', slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const other = await store.organizations.create({ name: 'Other', slug: `other-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `copies-${unique()}@shop.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'ar', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 });
    const stamp = (scans: number | null = null): UsageStamp => ({
      subjectKey: `org:${org.id}`,
      plan: scans === null ? 'business' : 'starter',
      door: 'PORTAL',
      actorUserId: user.id,
      ...(scans === null ? {} : { limits: { ...PLAN_LIMITS, starter: { ...PLAN_LIMITS.starter, scansPerMonth: scans } } }),
    });
    const { address } = await store.invoiceCopies.ensureAddress(org.id, user.id, newCopiesLocalPart(), T0);
    const email = async (over: { outcome?: 'RECEIVED' | 'OVER_CAP' | 'NOT_ACCEPTED' | 'DUPLICATE'; dedupe?: boolean; messageIdHash?: string; at?: Date; organizationId?: string; addressId?: string } = {}) => {
      const started = await store.invoiceCopies.startEmail(
        {
          id: randomUUID(),
          organizationId: over.organizationId ?? org.id,
          addressId: over.addressId ?? address.id,
          messageIdHash: over.messageIdHash ?? sha(),
          dedupe: over.dedupe ?? true,
          subjectKey: `org:${org.id}`,
          outcome: over.outcome ?? 'RECEIVED',
          subject: over.outcome === 'NOT_ACCEPTED' ? null : 'Invoice 3381',
          ignoredCount: 0,
          rawStorageKey: over.outcome === 'NOT_ACCEPTED' || over.outcome === 'DUPLICATE' ? null : `org/${org.id}/invoice-copies/x.eml`,
          receivedAt: over.at ?? T0,
        },
        over.at ?? T0,
      );
      return started.email;
    };
    const files = (n: number, contentSha256?: string): InvoiceCopyFile[] =>
      Array.from({ length: n }, (_, i) => {
        const attachmentId = randomUUID();
        return { id: randomUUID(), attachmentId, storageKey: `org/${org.id}/${attachmentId}`, filename: `invoice-${i}.pdf`, mimeType: 'application/pdf', sizeBytes: 3000 + i, contentSha256: contentSha256 ?? sha(), generation: 'g1' };
      });
    return { org, other, user, stamp, address, email, files };
  }

  const scansOf = async (store: LedgerStore, subjectKey: string) => (await store.usage.countersFor(subjectKey, [usageMonthOf(T0)])).find((c) => c.meter === 'SCANS')?.count ?? 0;

  describe(`${name} LedgerStore invoice copies contract (MUT-1297)`, () => {
    it('ensureAddress makes one ON address per profile, and answers it again', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(w.address).toMatchObject({ organizationId: w.org.id, status: 'ON', ownerUserId: w.user.id, replacedAt: null });
      expect(w.address.localPart).toMatch(/^inv-[a-hj-km-np-z2-9]{12}$/);
      const again = await store.invoiceCopies.ensureAddress(w.org.id, w.user.id, newCopiesLocalPart(), plus(MINUTE));
      expect(again).toEqual({ address: w.address, created: false });
      const both = await Promise.all([1, 2].map(() => store.invoiceCopies.ensureAddress(w.other.id, w.user.id, newCopiesLocalPart(), T0)));
      expect(both[0]!.address.id).toBe(both[1]!.address.id);
      expect(both.filter((b) => b.created)).toHaveLength(1);
      expect(await store.invoiceCopies.liveAddress(w.org.id)).toEqual(w.address);
      expect(await store.invoiceCopies.addressByLocalPart(w.address.localPart)).toEqual(w.address);
    });

    it('setEnabled switches ON and OFF, changed only on a change; turning on makes the actor the owner', async () => {
      const store = await makeStore();
      const w = await world(store);
      const { user: other } = await store.users.create({ email: `co-${unique()}@shop.ps`, displayName: 'Sami', passwordHash: 'x', locale: 'ar', organizationId: w.org.id, personal: { name: 'P', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 });
      expect(await store.invoiceCopies.setEnabled(w.org.id, false, w.user.id, plus(MINUTE))).toMatchObject({ changed: true, address: { status: 'OFF' } });
      expect(await store.invoiceCopies.setEnabled(w.org.id, false, w.user.id, plus(MINUTE))).toMatchObject({ changed: false, address: { status: 'OFF' } });
      expect(await store.invoiceCopies.setEnabled(w.org.id, true, other.id, plus(2 * MINUTE))).toMatchObject({ changed: true, address: { status: 'ON', ownerUserId: other.id } });
      expect(await store.invoiceCopies.setEnabled(w.other.id, true, w.user.id, T0)).toBeNull();
    });

    it('replace retires the live address for good and issues a new ON one', async () => {
      const store = await makeStore();
      const w = await world(store);
      const local = newCopiesLocalPart();
      const replaced = await store.invoiceCopies.replace(w.org.id, local, w.user.id, plus(MINUTE));
      expect(replaced?.from).toMatchObject({ id: w.address.id, status: 'REPLACED', replacedAt: plus(MINUTE) });
      expect(replaced?.to).toMatchObject({ localPart: local, status: 'ON', ownerUserId: w.user.id });
      expect((await store.invoiceCopies.liveAddress(w.org.id))?.id).toBe(replaced!.to.id);
      expect(await store.invoiceCopies.addressByLocalPart(w.address.localPart)).toMatchObject({ status: 'REPLACED' });
      expect(await store.invoiceCopies.replacedSince(w.org.id, T0)).toBe(1);
      expect(await store.invoiceCopies.replacedSince(w.org.id, plus(2 * MINUTE))).toBe(0);
      expect(await store.invoiceCopies.replace(w.other.id, newCopiesLocalPart(), w.user.id, T0)).toBeNull();
    });

    it('one filing row per message per address; DUPLICATE and NOT_ACCEPTED rows take no key', async () => {
      const store = await makeStore();
      const w = await world(store);
      const hash = sha();
      const first = await w.email({ messageIdHash: hash });
      const second = await store.invoiceCopies.startEmail({ id: randomUUID(), organizationId: w.org.id, addressId: w.address.id, messageIdHash: hash, dedupe: true, subjectKey: 'x', outcome: 'RECEIVED', subject: null, ignoredCount: 0, rawStorageKey: null, receivedAt: T0 }, T0);
      expect(second).toEqual({ kind: 'exists', email: first });
      const dup1 = await w.email({ messageIdHash: hash, dedupe: false, outcome: 'DUPLICATE' });
      const dup2 = await w.email({ messageIdHash: hash, dedupe: false, outcome: 'NOT_ACCEPTED' });
      expect(dup1.dedupeKey).toBeNull();
      expect(dup2).toMatchObject({ dedupeKey: null, subject: null });
      expect(await store.invoiceCopies.countSince(w.address.id, T0)).toBe(3);
      expect(await store.invoiceCopies.countSince(w.address.id, plus(MINUTE))).toBe(0);
    });

    it('file puts every attachment To review and counts a scan each, in one step', async () => {
      const store = await makeStore();
      const w = await world(store);
      const row = await w.email();
      const filed = await store.invoiceCopies.file({ emailId: row.id, organizationId: w.org.id, uploadedByUserId: w.user.id, files: w.files(2), usage: w.stamp(), from: ['RECEIVED'] }, plus(MINUTE));
      if (filed.kind !== 'filed') throw new Error(filed.kind);
      expect(filed.email).toMatchObject({ outcome: 'FILED', itemCount: 2 });
      expect(filed.items).toHaveLength(2);
      expect(filed.items[0]).toMatchObject({ status: 'TO_REVIEW', source: 'EMAIL', readStatus: 'PENDING', readRequestedAt: plus(MINUTE), scanStatus: 'PENDING', objectGeneration: 'g1', copyEmailId: row.id, uploadedByUserId: w.user.id, version: 1 });
      expect(await scansOf(store, `org:${w.org.id}`)).toBe(2);
      expect((await store.incomeInvoices.list(w.org.id, {}, { cursor: null, limit: 10 })).items).toHaveLength(2);
      // Filed once: a second file of the same row writes nothing.
      expect(await store.invoiceCopies.file({ emailId: row.id, organizationId: w.org.id, uploadedByUserId: w.user.id, files: w.files(1), usage: w.stamp(), from: ['RECEIVED'] }, plus(MINUTE))).toMatchObject({ kind: 'not_open', email: { outcome: 'FILED' } });
      expect(await scansOf(store, `org:${w.org.id}`)).toBe(2);
    });

    it('at the scan cap nothing is written, not even the attachments that fit', async () => {
      const store = await makeStore();
      const w = await world(store);
      const row = await w.email();
      const res = await store.invoiceCopies.file({ emailId: row.id, organizationId: w.org.id, uploadedByUserId: w.user.id, files: w.files(2), usage: w.stamp(1), from: ['RECEIVED'] }, plus(MINUTE));
      expect(res).toEqual({ kind: 'plan_limit', used: 0, cap: 1 });
      expect(await store.invoiceCopies.getEmail(row.id)).toMatchObject({ outcome: 'RECEIVED', itemCount: 0 });
      expect((await store.incomeInvoices.list(w.org.id, {}, { cursor: null, limit: 10 })).items).toEqual([]);
      expect(await scansOf(store, `org:${w.org.id}`)).toBe(0);
    });

    it('fileUnread files one unreadable item and counts no scan', async () => {
      const store = await makeStore();
      const w = await world(store);
      const row = await w.email();
      const [file] = w.files(1);
      const res = await store.invoiceCopies.fileUnread({ emailId: row.id, organizationId: w.org.id, uploadedByUserId: w.user.id, file: file!, from: ['RECEIVED'] }, plus(MINUTE));
      if (res.kind !== 'filed') throw new Error(res.kind);
      expect(res.email).toMatchObject({ outcome: 'NO_ATTACHMENT', itemCount: 1 });
      expect(res.items[0]).toMatchObject({ status: 'TO_REVIEW', source: 'EMAIL', readStatus: 'FAILED', readFailReason: 'no_attachment', copyEmailId: row.id });
      expect(await scansOf(store, `org:${w.org.id}`)).toBe(0);
    });

    it('settle moves an outcome only from the given ones', async () => {
      const store = await makeStore();
      const w = await world(store);
      const row = await w.email();
      expect(await store.invoiceCopies.settle(row.id, { outcome: 'OVER_CAP', from: ['RECEIVED'], heldUntil: plus(31 * DAY) }, plus(MINUTE))).toBe(true);
      expect(await store.invoiceCopies.settle(row.id, { outcome: 'FILED', from: ['RECEIVED'] }, plus(MINUTE))).toBe(false);
      expect(await store.invoiceCopies.getEmail(row.id)).toMatchObject({ outcome: 'OVER_CAP', heldUntil: plus(31 * DAY), rawStorageKey: `org/${w.org.id}/invoice-copies/x.eml` });
      expect(await store.invoiceCopies.settle(row.id, { outcome: 'EXPIRED', from: ['OVER_CAP'], rawStorageKey: null }, plus(MINUTE))).toBe(true);
      expect(await store.invoiceCopies.getEmail(row.id)).toMatchObject({ outcome: 'EXPIRED', rawStorageKey: null });
    });

    it('recent: the profile\'s rows since a time, newest first, with their items', async () => {
      const store = await makeStore();
      const w = await world(store);
      const old = await w.email({ at: T0 });
      const newer = await w.email({ at: plus(MINUTE) });
      await store.invoiceCopies.file({ emailId: newer.id, organizationId: w.org.id, uploadedByUserId: w.user.id, files: w.files(2), usage: null, from: ['RECEIVED'] }, plus(MINUTE));
      const otherAddress = (await store.invoiceCopies.ensureAddress(w.other.id, w.user.id, newCopiesLocalPart(), T0)).address;
      await w.email({ organizationId: w.other.id, addressId: otherAddress.id });
      const recent = await store.invoiceCopies.recent(w.org.id, T0, 20);
      expect(recent.map((r) => r.email.id)).toEqual([newer.id, old.id]);
      expect(recent[0]!.items).toHaveLength(2);
      expect(recent[1]!.items).toEqual([]);
      expect((await store.invoiceCopies.recent(w.org.id, plus(MINUTE), 20)).map((r) => r.email.id)).toEqual([newer.id]);
      expect(await store.invoiceCopies.recent(w.org.id, T0, 1)).toHaveLength(1);
    });

    it('the upkeep lists: held, held past its day, stuck; old rows go and their items forget them', async () => {
      const store = await makeStore();
      const w = await world(store);
      const held = await w.email({ at: T0 });
      await store.invoiceCopies.settle(held.id, { outcome: 'OVER_CAP', from: ['RECEIVED'], heldUntil: plus(31 * DAY) }, T0);
      const stuck = await w.email({ at: plus(MINUTE) });
      const filed = await w.email({ at: T0 });
      const res = await store.invoiceCopies.file({ emailId: filed.id, organizationId: w.org.id, uploadedByUserId: w.user.id, files: w.files(1), usage: null, from: ['RECEIVED'] }, T0);
      if (res.kind !== 'filed') throw new Error(res.kind);

      expect((await store.invoiceCopies.listHeld({}, plus(DAY), 10)).map((e) => e.id)).toContain(held.id);
      expect((await store.invoiceCopies.listHeld({ subjectKey: 'nobody' }, plus(DAY), 10)).map((e) => e.id)).not.toContain(held.id);
      expect((await store.invoiceCopies.listHeldExpired(plus(DAY), 10)).map((e) => e.id)).not.toContain(held.id);
      expect((await store.invoiceCopies.listHeldExpired(plus(32 * DAY), 10)).map((e) => e.id)).toContain(held.id);
      const stuckIds = (await store.invoiceCopies.listStuck(plus(20 * MINUTE), 10)).map((e) => e.id);
      expect(stuckIds).toContain(stuck.id);
      expect(stuckIds).not.toContain(filed.id);

      expect(await store.invoiceCopies.deleteRowsBefore(plus(40 * DAY))).toBeGreaterThanOrEqual(1);
      expect(await store.invoiceCopies.getEmail(filed.id)).toBeNull();
      // Held and in-flight rows are never deleted by age.
      expect(await store.invoiceCopies.getEmail(held.id)).not.toBeNull();
      expect(await store.invoiceCopies.getEmail(stuck.id)).not.toBeNull();
      expect((await store.incomeInvoices.getById(w.org.id, res.items[0]!.id))?.copyEmailId).toBeNull();
    });
  });

  describe(`${name} LedgerStore income invoices: what emailed copies need (MUT-1297)`, () => {
    const DONE = (number: string) => ({ status: 'DONE' as const, read: { number: { value: number, source: 'ocr', confidence: 0.9 } }, docType: 'TAX_INVOICE' as const, billToYou: false, readerVersion: 'invoice-1' });

    async function emailed(store: LedgerStore, w: Awaited<ReturnType<typeof world>>, at: Date, contentSha256?: string) {
      const row = await w.email({ at });
      const res = await store.invoiceCopies.file({ emailId: row.id, organizationId: w.org.id, uploadedByUserId: w.user.id, files: w.files(1, contentSha256), usage: null, from: ['RECEIVED'] }, at);
      if (res.kind !== 'filed') throw new Error(res.kind);
      return res.items[0]!;
    }

    it('finishRead stores the read number normalised; sameNumber finds live items of that type, oldest first', async () => {
      const store = await makeStore();
      const w = await world(store);
      const a = await emailed(store, w, T0);
      const b = await emailed(store, w, plus(MINUTE));
      await store.incomeInvoices.claimRead(a.id, T0, 90_000);
      expect(await store.incomeInvoices.finishRead(a.id, DONE(' inv 3381 '), T0)).toMatchObject({ kind: 'saved', record: { readNumber: 'INV3381' } });
      await store.incomeInvoices.claimRead(b.id, T0, 90_000);
      await store.incomeInvoices.finishRead(b.id, DONE('INV3381'), T0);
      expect((await store.incomeInvoices.sameNumber(w.org.id, { docType: 'TAX_INVOICE', readNumber: 'INV3381', excludeId: b.id })).map((r) => r.id)).toEqual([a.id]);
      expect(await store.incomeInvoices.sameNumber(w.org.id, { docType: 'RECEIPT', readNumber: 'INV3381', excludeId: b.id })).toEqual([]);
      expect(await store.incomeInvoices.sameNumber(w.other.id, { docType: 'TAX_INVOICE', readNumber: 'INV3381', excludeId: b.id })).toEqual([]);
      await store.incomeInvoices.discard(w.org.id, a.id, T0, plus(30 * DAY));
      expect(await store.incomeInvoices.sameNumber(w.org.id, { docType: 'TAX_INVOICE', readNumber: 'INV3381', excludeId: b.id })).toEqual([]);
    });

    it('closeAsDuplicate closes an untouched emailed copy only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const first = await emailed(store, w, T0);
      const second = await emailed(store, w, plus(MINUTE));
      expect(await store.incomeInvoices.closeAsDuplicate(second.id, first.id, plus(2 * MINUTE), plus(30 * DAY))).toBe(true);
      expect(await store.incomeInvoices.getById(w.org.id, second.id)).toMatchObject({ status: 'DISCARDED', discardReason: 'DUPLICATE', duplicateOf: first.id, discardedAt: plus(2 * MINUTE), purgeAfter: plus(30 * DAY), version: 1 });
      expect(await store.incomeInvoices.closeAsDuplicate(second.id, first.id, plus(2 * MINUTE), plus(30 * DAY))).toBe(false);

      const edited = await emailed(store, w, plus(3 * MINUTE));
      await store.incomeInvoices.saveEdited(w.org.id, edited.id, 1, { number: '1' }, T0);
      expect(await store.incomeInvoices.closeAsDuplicate(edited.id, first.id, T0, plus(30 * DAY))).toBe(false);

      const [upload] = await store.incomeInvoices.startUploads({ organizationId: w.org.id, uploadedByUserId: w.user.id, uploadBatchId: null, at: T0, files: [{ id: randomUUID(), attachmentId: randomUUID(), storageKey: 'k', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1, contentSha256: sha() }] });
      await store.incomeInvoices.complete({ organizationId: w.org.id, id: upload!.id, at: T0, generation: null, usage: null });
      expect(await store.incomeInvoices.closeAsDuplicate(upload!.id, first.id, T0, plus(30 * DAY))).toBe(false);
      expect(await store.incomeInvoices.getById(w.org.id, upload!.id)).toMatchObject({ status: 'TO_REVIEW', discardReason: null });
    });

    it('existingContentHashes: live items\' bytes within the window only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const digest = sha();
      const gone = sha();
      await emailed(store, w, T0, digest);
      const discarded = await emailed(store, w, T0, gone);
      await store.incomeInvoices.discard(w.org.id, discarded.id, T0, plus(30 * DAY));
      expect([...(await store.incomeInvoices.existingContentHashes(w.org.id, [digest, gone, sha()], plus(-DAY)))]).toEqual([digest]);
      expect((await store.incomeInvoices.existingContentHashes(w.org.id, [digest], plus(DAY))).size).toBe(0);
      expect((await store.incomeInvoices.existingContentHashes(w.other.id, [digest], plus(-DAY))).size).toBe(0);
    });
  });
}
