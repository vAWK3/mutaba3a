import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-2323 (epic MUT-2321) contract, in memory and on Postgres: a collection file's decisions (one row per customer and
 * currency, created on first use, fields left alone when not given) and its evidence (a row and its CASE_EVIDENCE file
 * together, listed per currency and for every currency, removed then purged). Each check reads only what it wrote.
 */
export function describeCollectionCasesStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const year = 1950 + Math.floor(Math.random() * 50);
  const at = (minute: number) => new Date(Date.UTC(year, 2, 3, 8, minute));

  async function world(store: LedgerStore) {
    const { user, personalOrganization } = await store.users.create({ email: `t-${unique()}@file.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const customer = await store.customers.create({ organizationId: personalOrganization.id, name: 'Acme', email: null, phone: null, notes: null }, at(0));
    return { user, org: personalOrganization.id, customer };
  }

  describe(`${name} collection file store (MUT-2323)`, () => {
    it('collectionCases: one row per customer and currency, made on first use, patched field by field', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.collectionCases.get(w.org, w.customer.id, 'ILS')).toBeNull();
      const first = await store.collectionCases.set({ organizationId: w.org, customerId: w.customer.id, currency: 'ILS', patch: { dismissedAt: at(1), dismissedUntil: '2026-11-13', dismissedByUserId: w.user.id }, at: at(1) });
      expect(first).toMatchObject({ dismissedUntil: '2026-11-13', actedAt: null, readyNotedAt: null });
      const second = await store.collectionCases.set({ organizationId: w.org, customerId: w.customer.id, currency: 'ILS', patch: { readyNotedAt: at(2) }, at: at(2) });
      expect(second).toMatchObject({ id: first.id, dismissedUntil: '2026-11-13', readyNotedAt: at(2) });
      await store.collectionCases.set({ organizationId: w.org, customerId: w.customer.id, currency: 'USD', patch: { actedAt: at(3), actedByUserId: w.user.id }, at: at(3) });
      expect((await store.collectionCases.listOf(w.org)).map((r) => r.currency).sort()).toEqual(['ILS', 'USD']);
    });

    it('caseEvidence: a row and its file together, per currency and for all, completed, removed, then purged', async () => {
      const store = await makeStore();
      const w = await world(store);
      const start = (id: string, currency: string | null, kind: 'AGREEMENT' | 'SERVICE_PROOF', minute: number) =>
        store.caseEvidence.start({ id, attachmentId: crypto.randomUUID(), organizationId: w.org, customerId: w.customer.id, currency, kind, filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${w.org}/case-evidence/${id}`, userId: w.user.id, requestId: null, at: at(minute) });
      const a = await start(crypto.randomUUID(), null, 'AGREEMENT', 1);
      const b = await start(crypto.randomUUID(), 'ILS', 'SERVICE_PROOF', 2);
      await start(crypto.randomUUID(), 'USD', 'SERVICE_PROOF', 3);
      expect(a.file).toMatchObject({ status: 'PENDING_UPLOAD', filename: 'a.pdf' });
      expect((await store.caseEvidence.listOf(w.org, w.customer.id, 'ILS')).map((e) => e.evidence.id)).toEqual([a.evidence.id, b.evidence.id]);
      expect((await store.caseEvidence.completeFile(w.org, a.evidence.id, at(4), 'g1'))?.status).toBe('READY');
      expect((await store.caseEvidence.get(w.org, a.evidence.id))?.file.status).toBe('READY');
      expect((await store.caseEvidence.remove({ organizationId: w.org, id: a.evidence.id, at: at(5) }))?.deletedAt).toEqual(at(5));
      expect(await store.caseEvidence.get(w.org, a.evidence.id)).toBeNull();
      expect(await store.caseEvidence.remove({ organizationId: w.org, id: a.evidence.id, at: at(6) })).toBeNull();
      expect((await store.caseEvidence.listOf(w.org, w.customer.id, 'ILS')).map((e) => e.evidence.id)).toEqual([b.evidence.id]);
      expect(await store.caseEvidence.purgeOld(at(5))).not.toContain(a.file.storageKey);
      expect(await store.caseEvidence.purgeOld(at(6))).toContain(a.file.storageKey);
    });
  });
}
