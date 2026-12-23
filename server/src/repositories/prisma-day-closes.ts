import { randomUUID } from 'node:crypto';
import type { IssuedDayClose, Prisma, PrismaClient } from '@prisma/client';
import { DAY_CLOSE_DOC_TYPES, dayCloseFigures, dayCloseWindow, type ByMethod, type DayCloseCash, type DayCloseDocType, type DayCloseDocument, type DayCloseRanges, type DayCloseTotals } from '../issuing/day-close.js';
import type { DayCloseRecord, IssuedDayCloseRepository } from '../issuing/day-close-records.js';
import { linesOfDocument } from '../issuing/payment-lines.js';
import { issuedRecordsOf } from './prisma.js';

/** An issue may hold its counter while it waits on the Tax Authority (MUT-572), and a close waits for it. */
const CLOSE_TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 } as const;

type Db = PrismaClient | Prisma.TransactionClient;
type StoredByMethod = Record<keyof ByMethod, string>;
type StoredTotals = Omit<DayCloseTotals, 'grossMinor' | 'netMinor' | 'vatMinor' | 'byMethod' | 'refunds' | 'creditNotes'> & { grossMinor: string; netMinor: string; vatMinor: string; byMethod: StoredByMethod; refunds: StoredByMethod; creditNotes: { count: number; grossMinor: string } };

const methodsOut = (m: ByMethod) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, String(v)])) as StoredByMethod;
const methodsIn = (m: StoredByMethod) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, BigInt(v)])) as ByMethod;
const totalsOut = (t: DayCloseTotals): StoredTotals => ({ ...t, grossMinor: String(t.grossMinor), netMinor: String(t.netMinor), vatMinor: String(t.vatMinor), byMethod: methodsOut(t.byMethod), refunds: methodsOut(t.refunds), creditNotes: { count: t.creditNotes.count, grossMinor: String(t.creditNotes.grossMinor) } });
const totalsIn = (t: StoredTotals): DayCloseTotals => ({ ...t, grossMinor: BigInt(t.grossMinor), netMinor: BigInt(t.netMinor), vatMinor: BigInt(t.vatMinor), byMethod: methodsIn(t.byMethod), refunds: methodsIn(t.refunds), creditNotes: { count: t.creditNotes.count, grossMinor: BigInt(t.creditNotes.grossMinor) } });

const toRecord = (row: IssuedDayClose): DayCloseRecord => ({
  ...row,
  ranges: row.ranges as unknown as DayCloseRanges,
  totals: (row.totals as unknown as StoredTotals[]).map(totalsIn),
});

/** The previous close and every document numbered since, read under whatever locks the caller holds. */
async function figuresNow(db: Db, organizationId: string, next: Partial<Record<DayCloseDocType, number>>, cash: DayCloseCash) {
  const previous = await db.issuedDayClose.findFirst({ where: { organizationId }, orderBy: { number: 'desc' }, select: { ranges: true } });
  const ranges = (previous?.ranges ?? null) as unknown as DayCloseRanges | null;
  const rows = await db.issuedDocument.findMany({
    where: { organizationId, OR: dayCloseWindow(ranges, next).map((w) => ({ docType: w.docType, number: { gt: w.after, lt: w.before } })) },
  });
  const records = await issuedRecordsOf(db, organizationId, rows);
  const refundIds = records.flatMap((r) => (r.refundId ? [r.refundId] : []));
  const refunds = new Map((await db.refund.findMany({ where: { organizationId, id: { in: refundIds } }, select: { id: true, method: true, amountMinor: true } })).map((f) => [f.id, f]));
  const documents: DayCloseDocument[] = records.map((r) => {
    const refund = r.refundId ? refunds.get(r.refundId) : undefined;
    return {
      docType: r.docType as DayCloseDocType, number: r.number, currency: r.currency, grossMinor: r.grossMinor, netMinor: r.netMinor, vatMinor: r.vatMinor,
      payments: r.docType === 'CREDIT_NOTE' ? [] : linesOfDocument(r),
      refund: refund ? { method: refund.method, amountMinor: refund.amountMinor } : null,
    };
  });
  return dayCloseFigures(ranges, documents, cash);
}

const nextOf = (counters: ReadonlyArray<{ docType: string; next: number }>) => Object.fromEntries(counters.map((c) => [c.docType, c.next])) as Partial<Record<DayCloseDocType, number>>;

/** MUT-1274: day closes on Postgres. */
export function prismaDayCloses(db: () => PrismaClient): IssuedDayCloseRepository {
  return {
    draft: async (organizationId, cash) => {
      const counters = await db().issuedDocumentCounter.findMany({ where: { organizationId, docType: { in: [...DAY_CLOSE_DOC_TYPES] } } });
      return figuresNow(db(), organizationId, nextOf(counters), cash);
    },
    close: (input, at) =>
      db().$transaction(async (tx) => {
        const { organizationId } = input;
        // Lock order, always: the day-close counter, then the document counters in one order. An issue holds its counter
        // until it commits, so every number below `next` is there to read.
        await tx.$executeRaw`INSERT INTO "issued_day_close_counters" ("organizationId", "next") VALUES (${organizationId}::uuid, 1) ON CONFLICT DO NOTHING`;
        const [counter] = await tx.$queryRaw<Array<{ next: number }>>`SELECT "next" FROM "issued_day_close_counters" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        const replay = await tx.issuedDayClose.findFirst({ where: { organizationId, requestKey: input.requestKey } });
        if (replay) return { kind: 'closed' as const, close: toRecord(replay), created: false };
        const same = await tx.issuedDayClose.findFirst({ where: { organizationId, businessDate: input.businessDate } });
        if (same) return { kind: 'already_closed' as const, number: same.number, closedAt: same.closedAt };
        const counters = await tx.$queryRaw<Array<{ docType: string; next: number }>>`SELECT "docType"::text AS "docType", "next" FROM "issued_document_counters" WHERE "organizationId" = ${organizationId}::uuid AND "docType"::text IN ('CREDIT_NOTE', 'RECEIPT', 'TAX_INVOICE_RECEIPT') ORDER BY "docType"::text FOR SHARE`;
        const figures = await figuresNow(tx, organizationId, nextOf(counters), input.cash);
        const row = await tx.issuedDayClose.create({
          data: {
            id: randomUUID(), organizationId, number: counter!.next, businessDate: input.businessDate, closedAt: at, closedByUserId: input.closedByUserId, closedByDeviceId: input.closedByDeviceId,
            ranges: figures.ranges as unknown as Prisma.InputJsonValue, totals: figures.totals.map(totalsOut) as unknown as Prisma.InputJsonValue,
            cashCurrency: input.cash.currency, openingFloatMinor: input.cash.openingFloatMinor, countedCashMinor: input.countedCashMinor, expectedCashMinor: figures.expectedCashMinor, requestKey: input.requestKey,
          },
        });
        await tx.$executeRaw`UPDATE "issued_day_close_counters" SET "next" = "next" + 1 WHERE "organizationId" = ${organizationId}::uuid`;
        return { kind: 'closed' as const, close: toRecord(row), created: true };
      }, CLOSE_TX_OPTIONS),
    list: async (organizationId, { from, to, before, limit }) =>
      (await db().issuedDayClose.findMany({
        where: { organizationId, ...(before ? { number: { lt: before } } : {}), businessDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } },
        orderBy: { number: 'desc' },
        take: limit,
      })).map(toRecord),
    getById: async (organizationId, id) => {
      const row = await db().issuedDayClose.findFirst({ where: { id, organizationId } });
      return row ? toRecord(row) : null;
    },
  };
}
