import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { documentMatch, parseDocumentSearch, searchedDocument, type DocumentSearch } from '../../accountants/document-search.js';
import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { IssueDocumentInput, LedgerStore } from '../ports.js';

/** The contract of the fold, shared with the web and the phone. Read as a file: server code never imports the web app (ADR-097). */
export const FOLD_VECTORS = JSON.parse(readFileSync(new URL('../../../../src/lib/text/search-fold.vectors.json', import.meta.url), 'utf8')) as { text: Array<{ in: string; out: string }> };

const at = (n: number) => new Date(Date.UTC(2026, 10, 22, 10, 0, n));

export async function searchProfile(store: LedgerStore): Promise<{ organizationId: string; userId: string }> {
  const id = randomUUID().slice(0, 8);
  const { user, personalOrganization } = await store.users.create({ email: `search-${id}@firm.ps`, displayName: 'Basel', passwordHash: 'x', locale: 'en', personal: { name: 'Studio', slug: `search-${id}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
  return { organizationId: personalOrganization.id, userId: user.id };
}

export async function searchDocument(store: LedgerStore, p: { organizationId: string; userId: string }, over: { customer?: string; docType?: 'TAX_INVOICE' | 'PAYMENT_REQUEST'; net?: bigint; documentDate?: string } = {}) {
  const docType = over.docType ?? 'TAX_INVOICE';
  const documentDate = over.documentDate ?? '2026-11-22';
  const name = over.customer ?? 'Acme';
  const customer = await store.customers.create({ organizationId: p.organizationId, name, email: null, phone: null, notes: null }, at(0));
  const input = {
    organizationId: p.organizationId, docType, documentDate, currency: 'ILS',
    composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate, dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Work', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: over.net ?? 100_000n, discountMinor: 0n }] }),
    issuer: { legalName: 'Studio', vatId: '123456782', dealerType: 'COMPANY' }, customerId: customer.id, customer: { name }, language: 'en', style: 'PROFESSIONAL', ink: 'BLACK', notes: null, dueDate: '2026-12-22', originalId: null,
    payment: null, appliesToDocumentId: null, fromEntry: null, allocationNumber: null, titlePrefix: 'Document', coreVersion: '1.0.0', jurisdiction: 'IL', jurisdictionPackVersion: '1.0.0', createdByUserId: p.userId, requestKey: randomUUID(), requestId: null,
  } as unknown as IssueDocumentInput;
  const result = await store.issuing.issue(input, at(1));
  if (result.kind !== 'issued') throw new Error(result.kind);
  return result.document;
}

/** MUT-1837: `issuing.searchAcross`, the same on the memory store and Postgres, held to `documentMatch`. */
export function describeLedgerStoreDocumentSearchContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore documents search contract (MUT-1837)`, () => {
    const ids = async (store: LedgerStore, organizationIds: string[], q: string, limit = 50) => (await store.issuing.searchAcross(organizationIds, parseDocumentSearch(q)!, limit)).items.map((d) => d.id);

    it('answers only for the profiles named: none for an empty list, never another’s', async () => {
      const store = await makeStore();
      const [a, b] = [await searchProfile(store), await searchProfile(store)];
      const [da, db] = [await searchDocument(store, a), await searchDocument(store, b)];
      for (const q of ['Acme', '1180.00']) {
        expect(await ids(store, [a.organizationId], q)).toEqual([da.id]);
        expect(await ids(store, [b.organizationId], q)).toEqual([db.id]);
        expect((await ids(store, [a.organizationId, b.organizationId], q)).sort()).toEqual([da.id, db.id].sort());
        expect(await ids(store, [], q)).toEqual([]);
        expect(await ids(store, [randomUUID()], q)).toEqual([]);
      }
    });

    it('newest first across profiles, cut at the limit', async () => {
      const store = await makeStore();
      const [a, b] = [await searchProfile(store), await searchProfile(store)];
      const first = await searchDocument(store, a, { documentDate: '2026-11-01' });
      const third = await searchDocument(store, b, { documentDate: '2026-11-03' });
      const second = await searchDocument(store, a, { documentDate: '2026-11-02' });
      const both = [a.organizationId, b.organizationId];
      const cut = await store.issuing.searchAcross(both, parseDocumentSearch('Acme')!, 2);
      expect([cut.items.map((d) => d.id), cut.more]).toEqual([[third.id, second.id], true]);
      const all = await store.issuing.searchAcross(both, parseDocumentSearch('Acme')!, 3);
      expect([all.items.map((d) => d.id), all.more]).toEqual([[third.id, second.id, first.id], false]);
      expect(all.items[0]!.lines).toHaveLength(1);
    });

    it('finds the number, the number as shown and the total, exactly', async () => {
      const store = await makeStore();
      const p = await searchProfile(store);
      const docs = [];
      for (let n = 0; n < 11; n++) docs.push(await searchDocument(store, p, { net: BigInt(1_000 + n) * 100n }));
      const request = await searchDocument(store, p, { docType: 'PAYMENT_REQUEST', net: 500_000n });
      expect(await ids(store, [p.organizationId], '10')).toEqual([docs[9]!.id]);
      expect(await ids(store, [p.organizationId], '١١')).toEqual([docs[10]!.id]);
      expect(await ids(store, [p.organizationId], 'PR-0001')).toEqual([request.id]);
      expect(await ids(store, [p.organizationId], '1,180')).toEqual([docs[0]!.id]);
      expect(await ids(store, [p.organizationId], '118')).toEqual([]);
    });

    it('folds a customer’s name as the shared vectors say; % and _ are ordinary characters', async () => {
      const store = await makeStore();
      const p = await searchProfile(store);
      const names = [...FOLD_VECTORS.text.map((v) => v.in), 'Save 100% Ltd', 'a_b\t  c', 'AXB c', 'ｆｕｌｌ width'];
      const docs = [];
      for (const customer of names) docs.push(await searchDocument(store, p, { customer }));
      const terms = [...FOLD_VECTORS.text.flatMap((v) => [v.in, v.out]), '100%', 'a_b c', 'full WIDTH', '%_%'];
      for (const term of terms) {
        const search: DocumentSearch | null = parseDocumentSearch(term);
        if (!search) continue;
        const expected = docs.filter((d) => documentMatch(search, searchedDocument(d)) !== null).map((d) => d.id);
        expect({ term, found: (await ids(store, [p.organizationId], term)).sort() }).toEqual({ term, found: expected.sort() });
        if (term !== '%_%') expect(expected.length, term).toBeGreaterThan(0);
      }
    });
  });
}
