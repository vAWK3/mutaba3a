import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-56: the malware scan's state machine in Postgres: the migration's default (PENDING), the claim's lease under two
 * concurrent claims (FOR UPDATE SKIP LOCKED), the conditional verdict, the give-up, and a receipt's generation riding the
 * same UPDATE as READY.
 */

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma scans (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(async () => {
    await store.disconnect();
  });

  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date('2026-12-03T10:00:00.000Z');
  const LEASE = 5 * 60_000;

  async function seed(s: LedgerStore) {
    const org = await s.organizations.create({ name: 'Studio', slug: `studio-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await s.users.create({ email: `s-${unique()}@studio.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'en', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 });
    const customer = await s.customers.create({ organizationId: org.id, name: 'Haddad', email: null, phone: null, notes: null }, T0);
    const attachment = async (generation: string | null = 'g1') => {
      const a = await s.attachments.create({ organizationId: org.id, kind: 'OTHER', filename: 'f.pdf', mimeType: 'application/pdf', sizeBytes: 10, customerId: customer.id, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null }, T0);
      await s.attachments.setKey(org.id, a.id, `org/${org.id}/${a.id}`);
      return (await s.attachments.complete(org.id, a.id, T0, generation))!;
    };
    const receipt = async (generation: string | null = 'g1') => {
      const r = await s.expenseReceipts.create({ organizationId: org.id, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-12-03', uploadedByUserId: user.id, requestId: null }, T0);
      await s.expenseReceipts.setKey(org.id, r.id, `org/${org.id}/expense-receipts/${r.id}`);
      return (await s.expenseReceipts.complete(org.id, r.id, T0, undefined, undefined, generation))!;
    };
    /** MUT-507: an invoice-inbox item completed onto To review. */
    const incomeInvoice = async (generation = 'ig1') => {
      const id = randomUUID();
      const attachmentId = randomUUID();
      await s.incomeInvoices.startUploads({ organizationId: org.id, uploadedByUserId: user.id, uploadBatchId: null, at: T0, files: [{ id, attachmentId, storageKey: `org/${org.id}/${attachmentId}`, filename: 'inv.pdf', mimeType: 'application/pdf', sizeBytes: 10, contentSha256: 'c'.repeat(64) }] });
      const done = await s.incomeInvoices.complete({ organizationId: org.id, id, at: T0, generation, usage: null });
      if (done.kind !== 'ready') throw new Error(done.kind);
      return done.record;
    };
    return { org, user, attachment, receipt, incomeInvoice };
  }

  describe('Prisma scans (MUT-56)', () => {
    it('a completed file starts PENDING with its generation and clock; the claim leases it once', async () => {
      const { attachment } = await seed(store);
      const a = await attachment();
      expect(a).toMatchObject({ status: 'READY', scanStatus: 'PENDING', objectGeneration: 'g1', scanAttempts: 0 });
      // the scan clock starts at the first claim, not at complete or at the migration
      expect(a.scanQueuedAt).toBeNull();
      const claimed = await drain(store, a.id);
      expect(claimed).toMatchObject({ kind: 'attachment', id: a.id, scanAttempts: 1, objectGeneration: 'g1' });
      expect(claimed!.scanQueuedAt.toISOString()).toBe(T0.toISOString());
    });

    it('two concurrent claims never take the same row', async () => {
      const { attachment } = await seed(store);
      const a = await attachment();
      const b = await attachment();
      const [one, two] = await Promise.all([store.scans.claimNext(T0, LEASE), store.scans.claimNext(T0, LEASE)]);
      const mine = [one, two].filter((t) => t && (t.id === a.id || t.id === b.id));
      expect(new Set(mine.map((t) => t!.id)).size).toBe(mine.length);
    });

    it('the verdict applies once, only for the pinned generation, and clears the lease', async () => {
      const { org, attachment } = await seed(store);
      const a = await attachment();
      const target = (await drain(store, a.id))!;
      expect(await store.scans.applyVerdict(target, 'other', { verdict: 'CLEAN', engine: 'clamav', signatures: [] }, T0)).toBe(false);
      expect(await store.scans.applyVerdict(target, 'g1', { verdict: 'CLEAN', engine: 'ClamAV 1.4', signatures: [] }, T0)).toBe(true);
      expect(await store.scans.applyVerdict(target, 'g1', { verdict: 'INFECTED', engine: 'x', signatures: ['y'] }, T0)).toBe(false);
      expect(await store.attachments.getById(org.id, a.id)).toMatchObject({ scanStatus: 'CLEAN', scanEngine: 'ClamAV 1.4', scanLeaseUntil: null });
    });

    it('a legacy row pins its generation once; a deleted row is never claimed or settled', async () => {
      const { org, attachment } = await seed(store);
      const legacy = await attachment(null);
      const target = (await drain(store, legacy.id))!;
      expect(target.objectGeneration).toBeNull();
      await store.scans.pinGeneration(target, 'g9');
      expect((await store.attachments.getById(org.id, legacy.id))?.objectGeneration).toBe('g9');
      await store.scans.pinGeneration(target, 'g10');
      expect((await store.attachments.getById(org.id, legacy.id))?.objectGeneration).toBe('g9');
      await store.attachments.softDelete(org.id, legacy.id, T0);
      expect(await store.scans.applyVerdict(target, 'g9', { verdict: 'CLEAN', engine: 'x', signatures: [] }, T0)).toBe(false);
      const gone = await attachment();
      await store.attachments.softDelete(org.id, gone.id, T0);
      expect(await drain(store, gone.id)).toBeNull();
    });

    it('failExhausted fails 5 attempts or 30 minutes, and rescan puts the file back', async () => {
      const { org, attachment } = await seed(store);
      const old = await attachment();
      await drain(store, old.id); // the first claim starts the clock
      const failed = await store.scans.failExhausted(new Date(T0.getTime() + 31 * 60_000), 5, 30 * 60_000);
      expect(failed.map((f) => f.id)).toContain(old.id);
      expect((await store.attachments.getById(org.id, old.id))?.scanStatus).toBe('FAILED');
      expect(await store.scans.rescan('attachment', old.id, T0)).toBe(true);
      expect(await store.attachments.getById(org.id, old.id)).toMatchObject({ scanStatus: 'PENDING', scanAttempts: 0 });
      expect(await store.scans.rescan('attachment', old.id, T0)).toBe(false);
    });

    it('expense receipts take the same path, and the report counts both tables', async () => {
      const { org, receipt } = await seed(store);
      const r = await receipt('rg1');
      expect(r).toMatchObject({ scanStatus: 'PENDING', objectGeneration: 'rg1' });
      const target = (await drain(store, r.id))!;
      expect(target.kind).toBe('expense_receipt');
      expect(await store.scans.applyVerdict(target, 'rg1', { verdict: 'INFECTED', engine: 'x', signatures: ['Eicar'] }, T0)).toBe(true);
      expect((await store.expenseReceipts.getById(org.id, r.id))?.scanStatus).toBe('INFECTED');
      const report = await store.scans.report();
      expect(report.expenseReceipts.INFECTED).toBeGreaterThanOrEqual(1);
    });

    it('MUT-507: invoice-inbox items are the third kind, claimed while To review or approved, written only to their own table', async () => {
      const { org, user, incomeInvoice } = await seed(store);
      const item = await incomeInvoice();
      expect(item).toMatchObject({ scanStatus: 'PENDING', objectGeneration: 'ig1' });
      const target = (await drain(store, item.id))!;
      expect(target).toMatchObject({ kind: 'income_invoice', organizationId: org.id, scanAttempts: 1, filename: 'inv.pdf' });
      expect(await store.scans.applyVerdict(target, 'ig1', { verdict: 'CLEAN', engine: 'ClamAV 1.4', signatures: [] }, T0)).toBe(true);
      expect(await store.incomeInvoices.getById(org.id, item.id)).toMatchObject({ scanStatus: 'CLEAN', scanEngine: 'ClamAV 1.4', scannedAt: T0, scanLeaseUntil: null });
      expect(await store.expenseReceipts.getById(org.id, item.id)).toBeNull();
      // Discarded: never claimed, never settled.
      const discarded = await incomeInvoice('ig2');
      const late = (await drain(store, discarded.id))!;
      await store.incomeInvoices.discard(org.id, discarded.id, T0, new Date(T0.getTime() + 86_400_000));
      expect(await store.scans.applyVerdict(late, 'ig2', { verdict: 'CLEAN', engine: 'x', signatures: [] }, T0)).toBe(false);
      // Approved and still pending (a rescan): claimed and settled.
      const approved = await incomeInvoice('ig3');
      await store.incomeInvoices.claimForApproval({ organizationId: org.id, id: approved.id, userId: user.id, at: T0, outcome: { action: 'attach', paymentId: randomUUID() } });
      const t3 = (await drain(store, approved.id))!;
      expect(await store.scans.markFailed(t3, T0)).toBe(true);
      expect(await store.scans.rescan('income_invoice', approved.id, T0)).toBe(true);
      const t4 = (await drain(store, approved.id))!;
      await store.scans.pinGeneration({ ...t4, objectGeneration: null }, 'other');
      expect(await store.scans.applyVerdict(t4, 'ig3', { verdict: 'INFECTED', engine: 'x', signatures: ['Eicar'] }, T0)).toBe(true);
      expect((await store.incomeInvoices.getById(org.id, approved.id))?.scanStatus).toBe('INFECTED');
      expect((await store.scans.report()).incomeInvoices.CLEAN).toBeGreaterThanOrEqual(1);
    });

    it('a moved receipt is scanned again, from the start', async () => {
      const { org, receipt } = await seed(store);
      const other = await store.organizations.create({ name: 'Other', slug: `other-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const r = await receipt('rg2');
      const target = (await drain(store, r.id))!;
      await store.scans.applyVerdict(target, 'rg2', { verdict: 'CLEAN', engine: 'x', signatures: [] }, T0);
      const moved = await store.expenseReceipts.moveToProfile({ organizationId: org.id, receiptId: r.id, targetOrganizationId: other.id, storageKey: `org/${other.id}/expense-receipts/${r.id}-n` });
      expect(moved.kind).toBe('moved');
      expect(await store.expenseReceipts.getById(other.id, r.id)).toMatchObject({ scanStatus: 'PENDING', objectGeneration: null, scanAttempts: 0 });
    });
  });

  /** Claims until the wanted row comes up (other tests' rows may be in the table); null when it never does. */
  /**
   * claimNext is database-wide: in a full run every other test file's pending scans (attachments, receipts and, since
   * MUT-507, inbox invoices) come first, so the bound is generous; it only stops a loop that never ends.
   */
  async function drain(s: LedgerStore, id: string) {
    for (let i = 0; i < 5000; i += 1) {
      const t = await s.scans.claimNext(T0, LEASE);
      if (!t) return null;
      if (t.id === id) return t;
    }
    return null;
  }
}
