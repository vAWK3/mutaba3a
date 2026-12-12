import { describe, expect, it } from 'vitest';
import type { StatementReading } from '../../bank-statements/types.js';
import type { LedgerStore, Organization } from '../ports.js';

/**
 * MUT-792 storage contract: a statement read's per-row choices, the hashed keys of rows already taken from a statement,
 * and the account tails of a profile's other reads. Memory and Postgres must agree.
 */
export function describeLedgerStoreStatementChoicesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 3, 10, 0, 0, ms));
  const org = (store: LedgerStore, label: string): Promise<Organization> =>
    store.organizations.create({ name: label, slug: `${label.toLowerCase()}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const reading = (tail: string | null): StatementReading => ({ kind: 'bank', accountTail: tail, statementDate: null, currency: 'ILS', transactions: [], unreadable: [], undecided: [], checks: [] });

  /** A DONE read on a new profile (nothing is read here: the job's end is what the store takes). */
  async function doneRead(store: LedgerStore, organizationId: string, tail: string | null = '1111') {
    const id = crypto.randomUUID();
    const created = await store.bankStatementReads.create({ id, organizationId, uploadedByUserId: null as unknown as string, storageKey: `k/${id}`, fileSha256: unique().padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date(Date.UTC(2026, 11, 10)), at: at(0) });
    if (created.kind !== 'created') throw new Error('not created');
    const finished = await store.bankStatementReads.finish(id, created.record.version, { status: 'DONE', result: reading(tail), pagesDone: 1, pagesTotal: 1 }, at(1));
    expect(finished).toBe('saved');
    return (await store.bankStatementReads.get(organizationId, id))!;
  }

  const choice = (over: Record<string, unknown> = {}) => ({ choice: 'EXPENSE' as const, categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: null, ...over });

  describe(`${name} LedgerStore statement choices contract (MUT-792)`, () => {
    it('saves a batch under the read’s version: DONE becomes REVIEW, the version moves, an upsert replaces a row’s choice', async () => {
      const store = await makeStore();
      const a = await org(store, 'A');
      const read = await doneRead(store, a.id);
      const saved = await store.bankStatementReads.saveChoices(a.id, read.id, read.version, [{ rowKey: 'r1', value: choice({ description: 'Coffee', occurredOn: '2026-11-02' }) }, { rowKey: 'r2', value: choice({ choice: 'INCOME', sign: 'IN' }) }], '00000000-0000-4000-8000-000000000001', at(2));
      expect(saved.kind).toBe('saved');
      if (saved.kind !== 'saved') return;
      expect(saved.record).toMatchObject({ status: 'REVIEW', version: read.version + 1 });
      const rows = await store.bankStatementReads.choices(read.id);
      expect(rows.map((r) => [r.rowKey, r.choice, r.description, r.occurredOn, r.sign])).toEqual([
        ['r1', 'EXPENSE', 'Coffee', '2026-11-02', null],
        ['r2', 'INCOME', null, null, 'IN'],
      ]);
      const again = await store.bankStatementReads.saveChoices(a.id, read.id, saved.record.version, [{ rowKey: 'r1', value: choice({ choice: 'LINK', link: { kind: 'expense', id: '00000000-0000-4000-8000-000000000002' } }) }, { rowKey: 'r2', value: null }], null as unknown as string, at(3));
      expect(again.kind).toBe('saved');
      const after = await store.bankStatementReads.choices(read.id);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({ rowKey: 'r1', choice: 'LINK', link: { kind: 'expense', id: '00000000-0000-4000-8000-000000000002' }, description: null });
    });

    it('MUT-1361: a read finishes with the AI’s answer, kept as written; without one it is null', async () => {
      const store = await makeStore();
      const a = await org(store, 'A');
      const id = crypto.randomUUID();
      const created = await store.bankStatementReads.create({ id, organizationId: a.id, uploadedByUserId: null as unknown as string, storageKey: `k/${id}`, fileSha256: unique().padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date(Date.UTC(2026, 11, 10)), at: at(0) });
      if (created.kind !== 'created') throw new Error('not created');
      const ai = { v: 1 as const, profileId: a.id, model: 'claude-haiku-5-5', rows: { r1: { vendor: 'Adobe', categoryId: '00000000-0000-4000-8000-000000000003' }, r2: { linkId: '00000000-0000-4000-8000-000000000004' } } };
      expect(await store.bankStatementReads.finish(id, created.record.version, { status: 'DONE', result: reading('1111'), pagesDone: 1, pagesTotal: 1, aiSuggestions: ai }, at(1))).toBe('saved');
      expect((await store.bankStatementReads.get(a.id, id))!.aiSuggestions).toEqual(ai);
      expect((await doneRead(store, a.id)).aiSuggestions ?? null).toBeNull();
    });

    it('MUT-1358: stores a row’s profile, with or without a choice of its own, and an upsert replaces it', async () => {
      const store = await makeStore();
      const a = await org(store, 'A');
      const b = await org(store, 'B');
      const read = await doneRead(store, a.id);
      const saved = await store.bankStatementReads.saveChoices(a.id, read.id, read.version, [
        { rowKey: 'r1', value: choice({ targetProfileId: b.id }) },
        { rowKey: 'r2', value: choice({ choice: null, targetProfileId: b.id }) },
        { rowKey: 'r3', value: choice() },
      ], null as unknown as string, at(2));
      expect(saved.kind).toBe('saved');
      if (saved.kind !== 'saved') return;
      expect((await store.bankStatementReads.choices(read.id)).map((r) => [r.rowKey, r.choice, r.targetProfileId ?? null])).toEqual([
        ['r1', 'EXPENSE', b.id],
        ['r2', null, b.id],
        ['r3', 'EXPENSE', null],
      ]);
      await store.bankStatementReads.saveChoices(a.id, read.id, saved.record.version, [{ rowKey: 'r1', value: choice() }], null as unknown as string, at(3));
      expect((await store.bankStatementReads.choices(read.id)).find((r) => r.rowKey === 'r1')?.targetProfileId ?? null).toBeNull();
    });

    it('refuses a stale version, a read that is not open, another profile’s read; writes nothing then', async () => {
      const store = await makeStore();
      const a = await org(store, 'A');
      const b = await org(store, 'B');
      const read = await doneRead(store, a.id);
      const stale = await store.bankStatementReads.saveChoices(a.id, read.id, read.version + 5, [{ rowKey: 'r1', value: choice() }], null as unknown as string, at(2));
      expect(stale).toMatchObject({ kind: 'stale', record: { id: read.id, version: read.version } });
      expect((await store.bankStatementReads.saveChoices(b.id, read.id, read.version, [{ rowKey: 'r1', value: choice() }], null as unknown as string, at(2))).kind).toBe('not_found');
      expect(await store.bankStatementReads.choices(read.id)).toEqual([]);
      const pendingId = crypto.randomUUID();
      await store.bankStatementReads.create({ id: pendingId, organizationId: a.id, uploadedByUserId: null as unknown as string, storageKey: 'k', fileSha256: 'e'.repeat(64), mimeType: 'application/pdf', sizeBytes: 1, expiresAt: new Date(Date.UTC(2026, 11, 10)), at: at(0) });
      expect((await store.bankStatementReads.saveChoices(a.id, pendingId, 1, [{ rowKey: 'r1', value: choice() }], null as unknown as string, at(2))).kind).toBe('not_ready');
    });

    it('deleting the read deletes its choices', async () => {
      const store = await makeStore();
      const a = await org(store, 'A');
      const read = await doneRead(store, a.id);
      await store.bankStatementReads.saveChoices(a.id, read.id, read.version, [{ rowKey: 'r1', value: choice() }], null as unknown as string, at(2));
      await store.bankStatementReads.remove(a.id, read.id);
      expect(await store.bankStatementReads.choices(read.id)).toEqual([]);
    });

    it('records the rows taken from a statement by hash, per profile, replacing a key it has already', async () => {
      const store = await makeStore();
      const a = await org(store, 'A');
      const b = await org(store, 'B');
      const h1 = 'a'.repeat(64);
      const h2 = 'b'.repeat(64);
      await store.bankStatementReads.recordRowKeys(a.id, [{ rowKeySha256: h1, statementMonth: '2026-10', entryKind: 'expense', entryId: null }], at(1));
      await store.bankStatementReads.recordRowKeys(a.id, [{ rowKeySha256: h1, statementMonth: '2026-11', entryKind: 'skip', entryId: null }, { rowKeySha256: h2, statementMonth: '2026-11', entryKind: 'income', entryId: null }], at(2));
      expect(await store.bankStatementReads.priorRowKeys(a.id, [h1, h2, 'c'.repeat(64)])).toEqual(
        expect.arrayContaining([
          { rowKeySha256: h1, statementMonth: '2026-11', entryKind: 'skip' },
          { rowKeySha256: h2, statementMonth: '2026-11', entryKind: 'income' },
        ]),
      );
      expect(await store.bankStatementReads.priorRowKeys(a.id, [h1, h2, 'c'.repeat(64)])).toHaveLength(2);
      expect(await store.bankStatementReads.priorRowKeys(b.id, [h1])).toEqual([]);
      expect(await store.bankStatementReads.priorRowKeys(a.id, [])).toEqual([]);
    });

    it('lists the account tails of the profile’s other reads, never the one being read nor another profile’s', async () => {
      const store = await makeStore();
      const a = await org(store, 'A');
      const b = await org(store, 'B');
      const first = await doneRead(store, a.id, '1111');
      const second = await doneRead(store, a.id, '2222');
      await doneRead(store, a.id, null);
      await doneRead(store, b.id, '9999');
      expect((await store.bankStatementReads.accountTails(a.id, first.id)).sort()).toEqual(['2222']);
      expect((await store.bankStatementReads.accountTails(a.id, second.id)).sort()).toEqual(['1111']);
    });
  });
}
