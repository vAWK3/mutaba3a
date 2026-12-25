import type { Prisma, PrismaClient } from '@prisma/client';
import { syncSources, type SyncResult } from '../general-ledger/engine.js';
import type { DatedRef, SourceRef, SourceType } from '../general-ledger/journal.js';
import { refKey } from '../general-ledger/journal.js';
import { POSTING_RULES } from '../general-ledger/rules/index.js';
import { sourceReader, type RecordFinder } from '../general-ledger/sources.js';
import type { PrismaPosting } from './prisma-general-ledger.js';
import { prismaJournalTx } from './prisma-gl-journal.js';
import { toOwnWithdrawal } from './prisma-own-withdrawals.js';
import type { ChequeRecord, SupplierCreditApplicationRecord, SupplierCreditRecord } from './ports.js';

type Tx = Prisma.TransactionClient;

const OLDEST = [{ createdAt: 'asc' }, { id: 'asc' }] as const satisfies Prisma.PaymentAllocationOrderByWithRelationInput[];

function prismaRecordFinder(tx: Tx): RecordFinder {
  return {
    async refs(organizationId) {
      const of = { organizationId };
      const dated = (type: SourceType, id: string, date: string, ...currencies: string[]): DatedRef => ({ type, id, date, currencies });
      return [
        ...(await tx.receivable.findMany({ where: of, select: { id: true, postingDate: true, writtenOffOn: true, currency: true } })).flatMap((r) => [dated('receivable', r.id, r.postingDate, r.currency), dated('receivable_write_off', r.id, r.writtenOffOn ?? r.postingDate)]),
        ...(await tx.receivableCredit.findMany({ where: of, select: { id: true, effectiveDate: true } })).map((r) => dated('receivable_credit', r.id, r.effectiveDate)),
        ...(await tx.payment.findMany({ where: of, select: { id: true, receivedOn: true, currency: true } })).map((r) => dated('payment', r.id, r.receivedOn, r.currency)),
        ...(await tx.refund.findMany({ where: of, select: { id: true, refundedOn: true, currency: true } })).map((r) => dated('refund', r.id, r.refundedOn, r.currency)),
        ...(await tx.expense.findMany({ where: of, select: { id: true, occurredOn: true, currency: true } })).map((r) => dated('expense', r.id, r.occurredOn, r.currency)),
        ...(await tx.bill.findMany({ where: of, select: { id: true, issueDate: true, currency: true } })).map((r) => dated('bill', r.id, r.issueDate, r.currency)),
        ...(await tx.billPayment.findMany({ where: of, select: { id: true, paidOn: true, currency: true } })).map((r) => dated('bill_payment', r.id, r.paidOn, r.currency)),
        ...(await tx.supplierCredit.findMany({ where: of, select: { id: true, issueDate: true, currency: true } })).map((r) => dated('supplier_credit', r.id, r.issueDate, r.currency)),
        ...(await tx.conversion.findMany({ where: of, select: { id: true, occurredOn: true, currency: true, toCurrency: true } })).map((r) => dated('conversion', r.id, r.occurredOn, r.currency, r.toCurrency)),
        ...(await tx.cheque.findMany({ where: of, select: { id: true, stateOn: true, currency: true } })).map((r) => dated('cheque', r.id, r.stateOn, r.currency)),
        ...(await tx.ownWithdrawal.findMany({ where: of, select: { id: true, occurredOn: true, currency: true } })).map((r) => dated('own_withdrawal', r.id, r.occurredOn, r.currency)),
        ...(await tx.issuedDocument.findMany({ where: of, select: { id: true, documentDate: true, currency: true } })).map((r) => dated('receipt_invoice', r.id, r.documentDate, r.currency)),
      ];
    },
    receivable: (organizationId, id) => tx.receivable.findFirst({ where: { id, organizationId, deletedAt: null } }),
    payment: (organizationId, id) => tx.payment.findFirst({ where: { id, organizationId } }),
    allocations: (organizationId, by) => tx.paymentAllocation.findMany({ where: { organizationId, ...by }, orderBy: [...OLDEST] }),
    credit: (organizationId, id) => tx.receivableCredit.findFirst({ where: { id, organizationId } }),
    creditIdsOn: async (organizationId, receivableId) => (await tx.receivableCredit.findMany({ where: { organizationId, receivableId }, select: { id: true } })).map((c) => c.id),
    refund: (organizationId, id) => tx.refund.findFirst({ where: { id, organizationId }, include: { sources: { select: { paymentId: true, amountMinor: true }, orderBy: { id: 'asc' } } } }),
    refundIdsFrom: async (organizationId, paymentId) => (await tx.refundSource.findMany({ where: { organizationId, paymentId }, select: { refundId: true } })).map((s) => s.refundId),
    expense: (organizationId, id) => tx.expense.findFirst({ where: { id, organizationId, deletedAt: null } }),
    bill: (organizationId, id) => tx.bill.findFirst({ where: { id, organizationId, deletedAt: null } }),
    billPayment: (organizationId, id) => tx.billPayment.findFirst({ where: { id, organizationId } }),
    billAllocations: (organizationId, by) => tx.billAllocation.findMany({ where: { organizationId, ...by }, orderBy: [...OLDEST] }),
    supplierCredit: async (organizationId, id) => (await tx.supplierCredit.findFirst({ where: { id, organizationId } })) as SupplierCreditRecord | null,
    creditApplications: async (organizationId, by) => (await tx.supplierCreditApplication.findMany({ where: { organizationId, reversedAt: null, ...by }, orderBy: [...OLDEST] })) as SupplierCreditApplicationRecord[],
    conversion: (organizationId, id) => tx.conversion.findFirst({ where: { id, organizationId, deletedAt: null } }),
    cheque: async (organizationId, id) => (await tx.cheque.findFirst({ where: { id, organizationId } })) as ChequeRecord | null,
    chequeOf: async (organizationId, owner) => (await tx.cheque.findFirst({ where: { organizationId, ...owner } })) as ChequeRecord | null,
    ownWithdrawal: async (organizationId, id) => {
      const row = await tx.ownWithdrawal.findFirst({ where: { id, organizationId } });
      return row && toOwnWithdrawal(row);
    },
    paymentAccountKind: async (organizationId, id) => (await tx.paymentAccount.findFirst({ where: { id, organizationId }, select: { kind: true } }))?.kind ?? null,
    async documents(organizationId, by) {
      const rows = await tx.issuedDocument.findMany({
        where: { organizationId, ...by },
        select: { id: true, docType: true, documentDate: true, issuedAt: true, currency: true, vatMinor: true, baseCurrency: true, fxRate: true, fxRateDate: true, receivableId: true, paymentId: true, shareReceivableId: true, originalId: true },
        orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(({ fxRate, ...row }) => ({ ...row, fxRate: fxRate?.toFixed(8) ?? null }));
    },
  };
}

export const prismaPosting: PrismaPosting = (tx) => ({ rules: POSTING_RULES, reader: sourceReader(prismaRecordFinder(tx)) });

/**
 * Every table whose rows post, and which records a written row touches. A write to one of these posts by construction
 * (`withPosting`), so a store method can't forget to; wiring.test.ts fails when the schema grows a money table named in
 * neither this map nor its list of ones that post nothing.
 */
interface MoneyTable {
  /** The columns `refs` reads, besides the id. */
  columns: readonly string[];
  refs(row: Record<string, string | null>): SourceRef[];
}
const ref = (type: SourceType, id: string | null | undefined): SourceRef[] => (id ? [{ type, id }] : []);
const own = (type: SourceType): MoneyTable => ({ columns: [], refs: (row) => ref(type, row.id) });
export const MONEY_TABLES = {
  receivable: { columns: [], refs: (row) => [...ref('receivable', row.id), ...ref('receivable_write_off', row.id)] },
  receivableCredit: own('receivable_credit'),
  payment: own('payment'),
  paymentAllocation: { columns: ['paymentId'], refs: (row) => ref('payment', row.paymentId) },
  refund: own('refund'),
  refundSource: { columns: ['refundId'], refs: (row) => ref('refund', row.refundId) },
  expense: own('expense'),
  bill: own('bill'),
  billPayment: own('bill_payment'),
  billAllocation: { columns: ['billPaymentId'], refs: (row) => ref('bill_payment', row.billPaymentId) },
  supplierCredit: own('supplier_credit'),
  supplierCreditApplication: { columns: ['creditId'], refs: (row) => ref('supplier_credit', row.creditId) },
  conversion: own('conversion'),
  cheque: own('cheque'),
  ownWithdrawal: own('own_withdrawal'),
  // It posts nothing itself: only a tax invoice for money already received has VAT of its own (rules/income.ts).
  issuedDocument: own('receipt_invoice'),
} as const satisfies Partial<Record<Uncapitalize<Prisma.ModelName>, MoneyTable>>;
export type MoneyModel = keyof typeof MONEY_TABLES;

/** One transaction's touched records, per profile. */
class Touched {
  readonly byProfile = new Map<string, Map<string, SourceRef>>();

  add(model: MoneyModel, row: Record<string, string | null>): void {
    const organizationId = row.organizationId;
    if (!organizationId) throw new Error(`general ledger: a ${model} write names no profile`);
    const refs = this.byProfile.get(organizationId) ?? new Map<string, SourceRef>();
    for (const touched of MONEY_TABLES[model].refs(row)) refs.set(refKey(touched), touched);
    this.byProfile.set(organizationId, refs);
  }
}

export interface PostingOptions {
  now?: () => Date;
  /** After the commit: what was posted, and the records left unposted because no rate was ever stored. */
  onPosted?: (organizationId: string, result: SyncResult) => void;
}

/** A posting may add a few statements per record: a bulk write (a statement Confirm) needs longer than Prisma's 5 s. */
const MIN_TIMEOUT_MS = 30_000;

type Args = Record<string, unknown> & { select?: Record<string, unknown>; data?: unknown; where?: unknown };
type Row = Record<string, string | null>;
type Delegate = Record<string, (args: Args) => Promise<unknown>>;

/**
 * The client a store with GENERAL_LEDGER on writes through: each transaction notes the money rows it wrote and, before it
 * commits, brings the journal in step with them (engine.ts). A posting that is refused undoes the write. A money write made
 * outside a transaction gets one. On a profile with no books this costs one indexed read per transaction.
 */
export function withPosting(client: PrismaClient, options: PostingOptions = {}): PrismaClient {
  const now = options.now ?? (() => new Date());

  async function inTransaction<T>(run: (tx: Tx) => Promise<T>, settings?: { timeout?: number }): Promise<T> {
    const results: Array<[string, SyncResult]> = [];
    const value = await client.$transaction(
      async (tx) => {
        results.length = 0;
        const touched = new Touched();
        const out = await run(watched(tx, (model, operation, args) => write(tx, touched, model, operation, args)) as Tx);
        // In id order, as each takes its profile's books: two writes over the same two profiles never cross.
        for (const [organizationId, refs] of [...touched.byProfile].sort(([a], [b]) => a.localeCompare(b))) results.push([organizationId, await syncSources(prismaJournalTx(tx), prismaPosting(tx), organizationId, [...refs.values()], { at: now() })]);
        return out;
      },
      { ...settings, timeout: Math.max(settings?.timeout ?? 0, MIN_TIMEOUT_MS) },
    );
    for (const [organizationId, result] of results) if (result.posted.length > 0 || result.withoutRate.length > 0) options.onPosted?.(organizationId, result);
    return value;
  }

  return watched(
    client,
    (model, operation, args) => inTransaction(async (tx) => (tx[model] as unknown as Delegate)[operation]!(args)),
    (run, settings) => (typeof run === 'function' ? inTransaction(run as (tx: Tx) => Promise<unknown>, settings) : client.$transaction(run as never)),
  ) as PrismaClient;
}

type OnWrite = (model: MoneyModel, operation: string, args: Args) => Promise<unknown>;
type OnTransaction = (run: unknown, settings?: { timeout?: number }) => Promise<unknown>;

/** `target` with its money tables' writes sent to `onWrite` (and its `$transaction` to `onTransaction`). */
function watched(target: Tx | PrismaClient, onWrite: OnWrite, onTransaction?: OnTransaction): unknown {
  const delegates = new Map<string, unknown>();
  // An empty target: the client's own proxy pins some of its properties.
  return new Proxy({}, {
    get(_, property) {
      if (property === '$transaction' && onTransaction) return onTransaction;
      const value = Reflect.get(target, property, target) as unknown;
      if (typeof property !== 'string' || !(property in MONEY_TABLES)) return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      if (!delegates.has(property)) delegates.set(property, watchedDelegate(property as MoneyModel, value as Delegate, onWrite));
      return delegates.get(property);
    },
  });
}

const READS = /^(find|count|aggregate|groupBy|fields$)/;

function watchedDelegate(model: MoneyModel, delegate: Delegate, onWrite: OnWrite): Delegate {
  return new Proxy({} as Delegate, {
    get(_, operation) {
      const value = Reflect.get(delegate, operation, delegate) as unknown;
      if (typeof operation !== 'string' || typeof value !== 'function') return value;
      if (READS.test(operation)) return (value as (...a: unknown[]) => unknown).bind(delegate);
      return (args: Args) => onWrite(model, operation, args);
    },
  });
}

/** Runs one money write in `tx` and notes the rows it touched, the ones that left their profile included. */
async function write(tx: Tx, touched: Touched, model: MoneyModel, operation: string, args: Args): Promise<unknown> {
  const delegate = tx[model] as unknown as Delegate;
  const columns = Object.fromEntries(['id', 'organizationId', ...MONEY_TABLES[model].columns].map((c) => [c, true]));
  const note = (rows: readonly Row[]) => rows.forEach((row) => touched.add(model, row));
  switch (operation) {
    case 'create':
    case 'update':
    case 'upsert':
    // The deleted row, as the statement gives it back: its entry is reversed (MUT-2531).
    case 'delete': {
      const moves = operation === 'update' && typeof args.data === 'object' && args.data !== null && 'organizationId' in args.data;
      if (moves) note([(await delegate.findUnique!({ where: args.where, select: columns })) as Row | null].filter((r) => r !== null));
      const row = await delegate[operation]!(args.select ? { ...args, select: { ...args.select, ...columns } } : args);
      note([row as Row]);
      return row;
    }
    // The rows the statement itself wrote: a read before it could miss one a concurrent write had just made to match.
    case 'updateMany':
    case 'createMany': {
      const rows = (await delegate[`${operation}AndReturn`]!({ ...args, select: columns })) as Row[];
      note(rows);
      return { count: rows.length };
    }
    default:
      throw new Error(`general ledger: ${model}.${operation} has no posting; add it to prisma-gl-posting.ts`);
  }
}
