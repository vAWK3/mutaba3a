import { AsyncLocalStorage } from 'node:async_hooks';
import { STORE_ACCESS } from '../auth/store-guard.js';
import type { SyncResult } from '../general-ledger/engine.js';
import { refKey, type DatedRef, type SourceRef, type SourceType } from '../general-ledger/journal.js';
import { POSTING_RULES } from '../general-ledger/rules/index.js';
import { sourceReader, type RecordFinder } from '../general-ledger/sources.js';
import { MemoryJournal } from './memory-gl-journal.js';
import type { MemoryLedgerStore, MemoryMoneyRows } from './memory.js';

type Row = { id: string; organizationId: string; createdAt: Date };

function memoryRecordFinder(rows: MemoryMoneyRows): RecordFinder {
  const of = <T extends Row>(map: ReadonlyMap<string, T>, organizationId: string, keep: (row: T) => boolean = () => true): T[] =>
    [...map.values()].filter((r) => r.organizationId === organizationId && keep(r)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  const one = <T extends { organizationId: string }>(map: ReadonlyMap<string, T>, organizationId: string, id: string): T | null => {
    const row = map.get(id);
    return row?.organizationId === organizationId ? row : null;
  };
  const live = <T extends { organizationId: string; deletedAt: Date | null }>(map: ReadonlyMap<string, T>, organizationId: string, id: string): T | null => {
    const row = one(map, organizationId, id);
    return row?.deletedAt ? null : row;
  };
  const matches = (by: object) => (row: object) => Object.entries(by).every(([key, value]) => (row as Record<string, unknown>)[key] === value);
  return {
    refs: async (o) => {
      const dated = <T extends Row>(map: ReadonlyMap<string, T>, to: (row: T) => DatedRef[]) => of(map, o).flatMap(to);
      const ref = (type: SourceType, row: { id: string }, date: string, ...currencies: string[]): DatedRef => ({ type, id: row.id, date, currencies });
      return [
        ...dated(rows.receivables, (r) => [ref('receivable', r, r.postingDate, r.currency), ref('receivable_write_off', r, r.writtenOffOn ?? r.postingDate)]),
        ...dated(rows.credits, (r) => [ref('receivable_credit', r, r.effectiveDate)]),
        ...dated(rows.payments, (r) => [ref('payment', r, r.receivedOn, r.currency)]),
        ...dated(rows.refunds, (r) => [ref('refund', r, r.refundedOn, r.currency)]),
        ...dated(rows.expenses, (r) => [ref('expense', r, r.occurredOn, r.currency)]),
        ...dated(rows.bills, (r) => [ref('bill', r, r.issueDate, r.currency)]),
        ...dated(rows.billPayments, (r) => [ref('bill_payment', r, r.paidOn, r.currency)]),
        ...dated(rows.supplierCredits, (r) => [ref('supplier_credit', r, r.issueDate, r.currency)]),
        ...dated(rows.conversions, (r) => [ref('conversion', r, r.occurredOn, r.currency, r.toCurrency)]),
        ...dated(rows.cheques, (r) => [ref('cheque', r, r.stateOn, r.currency)]),
        ...dated(rows.ownWithdrawals, (r) => [ref('own_withdrawal', r, r.occurredOn, r.currency)]),
        ...[...rows.documents.values()].filter((d) => d.organizationId === o).map((d) => ref('receipt_invoice', d, d.documentDate, d.currency)),
      ];
    },
    receivable: async (o, id) => live(rows.receivables, o, id),
    payment: async (o, id) => one(rows.payments, o, id),
    allocations: async (o, by) => of(rows.allocations, o, matches(by)),
    credit: async (o, id) => one(rows.credits, o, id),
    creditIdsOn: async (o, receivableId) => of(rows.credits, o, matches({ receivableId })).map((c) => c.id),
    refund: async (o, id) => one(rows.refunds, o, id),
    refundIdsFrom: async (o, paymentId) => of(rows.refunds, o, (f) => f.sources.some((s) => s.paymentId === paymentId)).map((f) => f.id),
    expense: async (o, id) => live(rows.expenses, o, id),
    bill: async (o, id) => live(rows.bills, o, id),
    billPayment: async (o, id) => one(rows.billPayments, o, id),
    billAllocations: async (o, by) => of(rows.billAllocations, o, matches(by)),
    supplierCredit: async (o, id) => one(rows.supplierCredits, o, id),
    creditApplications: async (o, by) => of(rows.creditApplications, o, (a) => !a.reversedAt && matches(by)(a)),
    conversion: async (o, id) => live(rows.conversions, o, id),
    cheque: async (o, id) => one(rows.cheques, o, id),
    chequeOf: async (o, owner) => of(rows.cheques, o, matches(owner))[0] ?? null,
    ownWithdrawal: async (o, id) => one(rows.ownWithdrawals, o, id),
    paymentAccountKind: async (o, id) => one(rows.paymentAccounts, o, id)?.kind ?? null,
    documents: async (o, by) => [...rows.documents.values()].filter((d) => d.organizationId === o && matches(by)(d)).sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime() || a.id.localeCompare(b.id)),
  };
}

const TYPES_OF: ReadonlyArray<[Exclude<keyof MemoryMoneyRows, 'allocations' | 'billAllocations' | 'creditApplications' | 'paymentAccounts'>, readonly SourceType[]]> = [
  ['receivables', ['receivable', 'receivable_write_off']], ['credits', ['receivable_credit']], ['payments', ['payment']], ['refunds', ['refund']], ['expenses', ['expense']], ['bills', ['bill']],
  ['billPayments', ['bill_payment']], ['supplierCredits', ['supplier_credit']], ['conversions', ['conversion']], ['cheques', ['cheque']], ['documents', ['receipt_invoice']], ['ownWithdrawals', ['own_withdrawal']],
];

/**
 * MUT-1282: the memory store posting as the server's does, for tests and the dev harness: after each store call, every
 * record of a profile with books is brought in step (the engine posts nothing for one that did not change), and a refusal
 * puts the money rows back. Postgres notes only the rows a transaction wrote (prisma-gl-posting.ts); the rules, the reader
 * and the engine are the same. Never imported by local mode (P2).
 */
export function memoryJournalOf(store: MemoryLedgerStore): MemoryJournal {
  return new MemoryJournal(store.generalLedger, { rules: POSTING_RULES, reader: sourceReader(memoryRecordFinder(store.moneyRows())) });
}

export function enableMemoryPosting(store: MemoryLedgerStore, options: { now?: () => Date; onPosted?: (organizationId: string, result: SyncResult) => void } = {}): void {
  const now = options.now ?? (() => new Date());
  const rows = store.moneyRows();
  const journal = memoryJournalOf(store);
  store.generalLedger.journal = journal;
  const running = new AsyncLocalStorage<true>();

  async function syncAll(): Promise<void> {
    for (const organizationId of store.generalLedger.profilesWithBooks()) {
      const refs = new Map<string, SourceRef>();
      for (const [table, types] of TYPES_OF) for (const row of rows[table].values()) if (row.organizationId === organizationId) for (const type of types) refs.set(refKey({ type, id: row.id }), { type, id: row.id });
      // A record that left the profile (a moved expense) is only in its journal.
      for (const ref of journal.sources(organizationId)) refs.set(refKey(ref), ref);
      const result = await store.generalLedger.sync(organizationId, [...refs.values()], { at: now() });
      if (result.posted.length > 0 || result.withoutRate.length > 0) options.onPosted?.(organizationId, result);
    }
  }

  async function posted(call: () => unknown): Promise<unknown> {
    if (store.generalLedger.profilesWithBooks().length === 0) return call();
    const before = structuredClone(rows);
    const out = await call();
    try {
      await syncAll();
    } catch (error) {
      for (const [table, map] of Object.entries(rows) as Array<[keyof MemoryMoneyRows, Map<string, unknown>]>) {
        map.clear();
        for (const [id, row] of before[table]) map.set(id, row);
      }
      throw error;
    }
    return out;
  }

  for (const name of Object.keys(STORE_ACCESS) as Array<keyof typeof STORE_ACCESS & keyof MemoryLedgerStore>) {
    const repository = store[name] as object;
    if (name === ('generalLedger' as typeof name) || typeof repository !== 'object') continue;
    const wrapped = new Proxy(repository, {
      get(target, property) {
        const value = Reflect.get(target, property, target) as unknown;
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          const call = () => (value as (...a: unknown[]) => unknown).apply(target, args);
          // A method another one calls posts with it, as inside one transaction.
          return running.getStore() ? call() : running.run(true, () => posted(call));
        };
      },
    });
    Object.defineProperty(store, name, { value: wrapped, configurable: true, enumerable: true, writable: true });
  }
}
