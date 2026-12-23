import { describe, expect, it } from 'vitest';
import type { StatementReading } from '../../bank-statements/types.js';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-1391 storage contract: an agent's review is found by its sender only. Every method that takes a profile id finds
 * uploaded statements and nothing else, so no list, count, schedule or check of a profile can show one. Memory and
 * Postgres must agree.
 */
export function describeLedgerStoreAgentReviewsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date('2026-12-23T10:00:00Z');
  const later = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
  const WEEK = later(7 * 24 * 60);
  const reading: StatementReading = {
    kind: 'unknown', accountTail: null, statementDate: null, currency: 'ILS', unreadable: [], undecided: [], checks: [],
    transactions: [{ page: 1, date: '2026-12-01', description: 'קפה', category: null, amountMinor: '-1800', currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey: 'r1', suggestedProfileId: null, receiptId: null, note: null }],
  };

  async function setup(store: LedgerStore) {
    const org = await store.organizations.create({ name: 'Studio', slug: `studio-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const person = async () =>
      (await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'P', passwordHash: 'x', locale: 'en', organizationId: org.id, personal: { name: 'P', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 })).user;
    const sender = await person();
    const other = await person();
    const linesSha256 = (unique() + unique() + unique() + unique()).padEnd(64, '0').slice(0, 64);
    const create = (over: { organizationId?: string; at?: Date; expiresAt?: Date; userId?: string } = {}) =>
      store.bankStatementReads.createAgentReview({ id: crypto.randomUUID(), organizationId: org.id, userId: sender.id, linesSha256, result: reading, expiresAt: WEEK, at: T0, ...over });
    return { org, sender, other, linesSha256, create };
  }

  describe(`${name} LedgerStore agent reviews (MUT-1391)`, () => {
    it('is DONE with its lines and no file, and the same lines are the same review for their sender, wherever it lives', async () => {
      const store = await makeStore();
      const { sender, other, create } = await setup(store);
      const first = await create();
      expect(first.kind).toBe('created');
      expect(first.record).toMatchObject({ source: 'agent', status: 'DONE', storageKey: null, uploadedByUserId: sender.id, version: 1, periodFrom: '2026-12-01', totalMinor: '-1800', openedAt: null });
      const elsewhere = await store.organizations.create({ name: 'Other', slug: `other-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      expect(await create({ organizationId: elsewhere.id })).toMatchObject({ kind: 'exists', record: { id: first.record.id } });
      expect((await create({ userId: other.id })).kind).toBe('created');
      // Expired: a new one.
      expect((await create({ at: later(8 * 24 * 60), expiresAt: later(15 * 24 * 60) })).kind).toBe('created');
    });

    it('is invisible to every profile-scoped method, and to anyone but its sender', async () => {
      const store = await makeStore();
      const { org, sender, other, create, linesSha256 } = await setup(store);
      const { id, version } = (await create()).record;
      const reads = store.bankStatementReads;
      expect(await reads.get(org.id, id)).toBeNull();
      expect(await reads.listFor(org.id, 50)).toEqual([]);
      expect(await reads.scheduleReads(org.id)).toEqual([]);
      expect(await reads.setPaymentAccount(org.id, id, null, T0)).toBeNull();
      const change = [{ rowKey: 'r1', value: { choice: 'SKIP' as const, categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: null, targetProfileId: null } }];
      const confirm = (agentOf?: string) => reads.confirm({ organizationId: org.id, readId: id, expectedVersion: version, confirmId: crypto.randomUUID(), statementMonth: '2026-12', requestKey: null, userId: sender.id, at: T0, entries: [], counts: { addedExpense: 0, addedIncome: 0, linked: 0, skipped: 0, duplicates: 0 }, audit: () => [], ...(agentOf ? { agentOf } : {}) });
      for (const agentOf of [undefined, other.id]) {
        expect((await reads.saveChoices(org.id, id, version, change, sender.id, T0, agentOf)).kind).toBe('not_found');
        expect((await confirm(agentOf)).kind).toBe('not_found');
        expect((await reads.undoConfirm({ organizationId: org.id, readId: id, at: T0, audit: () => [], ...(agentOf ? { agentOf } : {}) })).kind).toBe('not_found');
        expect(await reads.remove(org.id, id, agentOf)).toBeNull();
      }
      expect(await reads.getAgentReview(other.id, id)).toBeNull();
      expect(await reads.listAgentReviews(other.id, T0, 50)).toEqual([]);
      expect(await reads.getAgentReview(sender.id, id)).toMatchObject({ id });
      expect((await reads.listAgentReviews(sender.id, T0, 50)).map((r) => r.id)).toEqual([id]);
      // A file with the same hash is its own read.
      expect((await reads.create({ id: crypto.randomUUID(), organizationId: org.id, uploadedByUserId: sender.id, storageKey: `k/${id}`, fileSha256: linesSha256, mimeType: 'application/pdf', sizeBytes: 1, expiresAt: WEEK, at: T0 })).kind).toBe('created');
      expect((await reads.listFor(org.id, 50)).map((r) => r.source)).toEqual(['upload']);
    });

    it('Confirm writes captureSource mcp and keeps an expiry; Undo brings it back', async () => {
      const store = await makeStore();
      const { org, sender, create } = await setup(store);
      const { record } = await create();
      const expense = { occurredOn: '2026-12-01', amountMinor: 1800n, currency: 'ILS', title: null, vendor: 'קפה', categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null } as const;
      const refund = { ...expense, amountMinor: -500n };
      const done = await store.bankStatementReads.confirm({
        organizationId: org.id, readId: record.id, expectedVersion: 1, confirmId: crypto.randomUUID(), statementMonth: '2026-12', requestKey: null, userId: sender.id, at: T0, agentOf: sender.id,
        entries: [{ kind: 'expense', rowKeySha256: 'a'.repeat(64), targetProfileId: org.id, expense }, { kind: 'expense', rowKeySha256: 'b'.repeat(64), targetProfileId: org.id, expense: refund }],
        counts: { addedExpense: 2, addedIncome: 0, linked: 0, skipped: 0, duplicates: 0 }, audit: () => [],
      });
      if (done.kind !== 'confirmed') throw new Error(done.kind);
      expect(done.record.expiresAt).toEqual(WEEK);
      expect((await store.expenses.getById(org.id, done.made.expenseIds[0]!))?.captureSource).toBe('mcp');
      expect(await store.bankStatementReads.listAgentReviews(sender.id, T0, 50)).toEqual([]);
      expect((await store.bankStatementReads.listExpired(later(8 * 24 * 60), 1000)).map((r) => r.id)).toContain(record.id);
      expect((await store.bankStatementReads.undoConfirm({ organizationId: org.id, readId: record.id, at: T0, agentOf: sender.id, audit: () => [] })).kind).toBe('undone');
      expect((await store.bankStatementReads.listAgentReviews(sender.id, T0, 50)).map((r) => r.status)).toEqual(['REVIEW']);
      expect(await store.bankStatementReads.remove(org.id, record.id, sender.id)).toMatchObject({ id: record.id });
    });

    it('its push is due once it is old enough and unopened, taken by one run, and given back when held', async () => {
      const store = await makeStore();
      const { sender, create } = await setup(store);
      const { id } = (await create()).record;
      const reads = store.bankStatementReads;
      const due = async (before: Date) => (await reads.listAgentPushDue(before, before, 1000)).map((r) => r.id).includes(id);
      expect(await due(later(-1))).toBe(false);
      expect(await due(later(0))).toBe(true);
      expect(await reads.claimAgentPush(id, later(15))).toBe(true);
      expect(await reads.claimAgentPush(id, later(15))).toBe(false);
      expect(await due(later(15))).toBe(false);
      await reads.releaseAgentPush(id);
      expect(await due(later(15))).toBe(true);
      await reads.markAgentReviewOpened(sender.id, id, later(16));
      await reads.markAgentReviewOpened(sender.id, id, later(17));
      expect((await reads.getAgentReview(sender.id, id))?.openedAt).toEqual(later(16));
      expect(await due(later(20))).toBe(false);
      expect(await reads.claimAgentPush(id, later(20))).toBe(false);
    });
  });
}
