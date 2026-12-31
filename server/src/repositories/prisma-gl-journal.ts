import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { JournalTx } from '../general-ledger/engine.js';
import { isLinkableFileKind, type ManualJournalTx } from '../general-ledger/manual.js';
import type { ReportFilter, ReportLine } from '../general-ledger/reports.js';
import type { EventAnswer, PartnerCredential, PartnerJournalTx, PartnerLedgerEvent } from '../general-ledger/partner-events/records.js';
import type { PartnerEventKind } from '../general-ledger/partner-events/types.js';
import type { Posting } from '../general-ledger/journal.js';
import { OPENING_KEY, type ReplayTx } from '../general-ledger/replay/records.js';
import { recordPartnerEvents } from './prisma-partner-events.js';
import { isBlended } from '../fx-blend.js';
import { type EcbDayRates, rateFor } from '../general-ledger/fx.js';
import { DIMENSION_KEYS, type EntryCursor, type EntryFilter, type EntryPage, type EntryPaging, type GlEntry, type GlEntryView, type GlLine } from '../general-ledger/journal.js';

type Tx = Prisma.TransactionClient;

const WITH_LINES = { lines: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.GlEntryInclude;
const VIEW = { ...WITH_LINES, reversedBy: { select: { id: true } }, attachments: { select: { attachmentId: true }, orderBy: { attachmentId: 'asc' } } } as const satisfies Prisma.GlEntryInclude;

type EntryRow = Prisma.GlEntryGetPayload<{ include: typeof WITH_LINES }>;

const LINE_KEYS = ['lineNo', 'accountId', 'debitMinor', 'creditMinor', 'originalMinor', 'originalCurrency', 'rateSource', 'rateDate', ...DIMENSION_KEYS, 'memo'] as const satisfies readonly (keyof GlLine)[];
const toLine = (row: EntryRow['lines'][number]): GlLine => ({ ...(Object.fromEntries(LINE_KEYS.map((key) => [key, row[key]])) as Omit<GlLine, 'rate'>), rate: row.rate.toFixed(8) });
const toEntry = ({ lines, ...row }: EntryRow): GlEntry => ({ ...row, lines: lines.map(toLine) });
const toView = ({ reversedBy, attachments, ...row }: Prisma.GlEntryGetPayload<{ include: typeof VIEW }>): GlEntryView => ({ ...toEntry(row), reversedById: reversedBy?.id ?? null, attachmentIds: attachments.map((a) => a.attachmentId) });

/** An opening record as the entry it stands for (engine.ts). */
type MinorKey = 'debitMinor' | 'creditMinor' | 'originalMinor';
const linesToJson = (lines: readonly GlLine[]): Prisma.InputJsonArray => lines.map(({ debitMinor, creditMinor, originalMinor, ...rest }) => ({ ...rest, debitMinor: String(debitMinor), creditMinor: String(creditMinor), originalMinor: String(originalMinor) }));
const toOpening = ({ id, organizationId, sourceType, sourceId, entryDate, fingerprint, sourceVersion, documentRef, postedAt, lines }: Prisma.GlOpeningRecordGetPayload<object>): GlEntry => ({
  id, organizationId, sourceType, sourceId, entryDate, fingerprint, sourceVersion, documentRef, postedAt, fiscalYear: Number(entryDate.slice(0, 4)), number: 0, kind: 'OPENING', sourceKey: null, reversalOfId: null, memo: null, actorType: 'SYSTEM', actorId: null, partnerEventId: null,
  lines: (lines as unknown as Array<Omit<GlLine, MinorKey> & Record<MinorKey, string>>).map((l) => ({ ...l, debitMinor: BigInt(l.debitMinor), creditMinor: BigInt(l.creditMinor), originalMinor: BigInt(l.originalMinor) })),
});

/** The books row: a posting's lock, and a month close's (after the organization's). Nothing to lock on a profile with no books. */
export async function lockBooks(tx: Tx, organizationId: string): Promise<void> {
  await tx.$queryRaw`SELECT "organizationId" FROM gl_books WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
}

/** MUT-1281: the journal on one Postgres transaction (engine.ts `JournalTx`). The books row is read once per transaction. */
export function prismaJournalTx(tx: Tx): JournalTx {
  const books = new Map<string, ReturnType<JournalTx['books']>>();
  const charts = new Map<string, ReturnType<JournalTx['chart']>>();
  const once = <T>(cache: Map<string, Promise<T>>, key: string, read: () => Promise<T>) => {
    const hit = cache.get(key) ?? read();
    cache.set(key, hit);
    return hit;
  };
  return {
    books: (organizationId) => once(books, organizationId, () => tx.glBooks.findUnique({ where: { organizationId } })),
    async lock(organizationId) {
      // One posting at a time per profile, so the live entry read next is the last one. A month close takes this row too, so
      // the watermark is a plain read: a write holding its records must not wait for the organization's row, which others
      // take before those records.
      await lockBooks(tx, organizationId);
      const [row] = await tx.$queryRaw<Array<{ closedThroughMonth: string | null; timezone: string }>>`SELECT "closedThroughMonth", "timezone" FROM organizations WHERE id = ${organizationId}::uuid`;
      if (!row) throw new Error('general ledger: no such profile');
      return row;
    },
    chart: (organizationId) =>
      once(charts, organizationId, async () => ({
        accounts: await tx.glAccount.findMany({ where: { organizationId } }),
        mappings: await tx.glMapping.findMany({ where: { organizationId } }),
      })),
    async liveEntry(organizationId, { type, id }) {
      const row = await tx.glEntry.findFirst({ where: { organizationId, sourceType: type, sourceId: id, kind: 'SOURCE', reversedBy: { is: null } }, include: WITH_LINES });
      return row ? toEntry(row) : null;
    },
    async liveEntries(organizationId) {
      const rows = await tx.glEntry.findMany({ where: { organizationId, sourceType: { not: null }, kind: 'SOURCE', reversedBy: { is: null } }, include: WITH_LINES });
      return rows.map(toEntry);
    },
    async originalTotals(organizationId, accountIds) {
      const side = (where: Prisma.GlLineWhereInput) => tx.glLine.groupBy({ by: ['accountId', 'originalCurrency'], where: { organizationId, accountId: { in: [...accountIds] }, ...where }, _sum: { originalMinor: true } });
      const [debits, credits] = [await side({ debitMinor: { gt: 0 } }), await side({ creditMinor: { gt: 0 } })];
      return [
        ...debits.map((r) => ({ accountId: r.accountId, currency: r.originalCurrency, debitMinorOriginal: r._sum.originalMinor ?? 0n, creditMinorOriginal: 0n })),
        ...credits.map((r) => ({ accountId: r.accountId, currency: r.originalCurrency, debitMinorOriginal: 0n, creditMinorOriginal: r._sum.originalMinor ?? 0n })),
      ];
    },
    postings: (organizationId, { type, id }) => tx.glEntry.count({ where: { organizationId, sourceType: type, sourceId: id, kind: 'SOURCE' } }),
    async insert({ lines, ...draft }) {
      const { organizationId, entryDate } = draft;
      const fiscalYear = Number(entryDate.slice(0, 4));
      const { next: number } = await tx.glEntryCounter.upsert({
        where: { organizationId_fiscalYear: { organizationId, fiscalYear } },
        create: { organizationId, fiscalYear, next: 1 },
        update: { next: { increment: 1 } },
      });
      const entry = { ...draft, fiscalYear, number };
      await tx.glEntry.create({ data: entry });
      await tx.glLine.createMany({ data: lines.map((line) => ({ ...line, id: randomUUID(), entryId: entry.id, organizationId, entryDate })) });
      return { ...entry, lines };
    },
    async openingRecord(organizationId, { type, id }) {
      const row = await tx.glOpeningRecord.findUnique({ where: { organizationId_sourceType_sourceId: { organizationId, sourceType: type, sourceId: id } } });
      return row && !row.retiredAt ? toOpening(row) : null;
    },
    openingRecords: async (organizationId) => (await tx.glOpeningRecord.findMany({ where: { organizationId, retiredAt: null } })).map(toOpening),
    async putOpeningRecord(organizationId, { type, id }, entry) {
      const where = { organizationId_sourceType_sourceId: { organizationId, sourceType: type, sourceId: id } };
      if (!entry) return void (await tx.glOpeningRecord.delete({ where }));
      const { entryDate, fingerprint, sourceVersion, documentRef, postedAt } = entry;
      const data = { entryDate, fingerprint: fingerprint!, sourceVersion, documentRef, postedAt, lines: linesToJson(entry.lines) };
      await tx.glOpeningRecord.upsert({ where, create: { ...data, id: entry.id, organizationId, sourceType: type, sourceId: id }, update: data });
    },
    async retireOpeningRecord(organizationId, { type, id }, at) {
      await tx.glOpeningRecord.update({ where: { organizationId_sourceType_sourceId: { organizationId, sourceType: type, sourceId: id } }, data: { retiredAt: at } });
    },
    heldEvents: (organizationId) => tx.glPartnerEvent.count({ where: { organizationId, status: 'HELD' } }),
    async rate(from, home, date) {
      const nearest = async <T>(find: (where: { lte: string } | { gt: string }, order: 'asc' | 'desc') => Promise<T | null>) => (await find({ lte: date }, 'desc')) ?? find({ gt: date }, 'asc');
      const usd = await nearest((day, order) => tx.fxDailyRate.findFirst({ where: { base: 'EUR', quote: 'USD', date: day }, orderBy: { date: order } }));
      const ils = usd && (await tx.fxDailyRate.findUnique({ where: { date_base_quote: { date: usd.date, base: 'EUR', quote: 'ILS' } } }));
      const gbp = usd && (await tx.fxDailyRate.findUnique({ where: { date_base_quote: { date: usd.date, base: 'EUR', quote: 'GBP' } } }));
      const blend: NonNullable<EcbDayRates['blend']> = {};
      for (const quote of [from, home].filter(isBlended)) {
        const row = await nearest((day, order) => tx.fxDailyRate.findFirst({ where: { base: 'USD', quote, date: day }, orderBy: { date: order } }));
        if (row) blend[quote] = { perUsd: row.rate.toFixed(8), publishedOn: row.publishedOn };
      }
      const boi = home === 'ILS' ? await nearest((day, order) => tx.representativeRate.findFirst({ where: { currency: from, publishedOn: day }, orderBy: { publishedOn: order } })) : null;
      return rateFor(
        { ecb: usd && ils ? { publishedOn: usd.publishedOn, usd: usd.rate.toFixed(8), ils: ils.rate.toFixed(8), ...(gbp ? { gbp: gbp.rate.toFixed(8) } : {}), blend } : null, boi: boi ? { publishedOn: boi.publishedOn, rate: boi.rate.toFixed(8) } : null },
        from, home, date,
      );
    },
  };
}

const pastCursor = (cursor: EntryCursor, oldestFirst: boolean): Prisma.GlEntryWhereInput => {
  const past = <T>(value: T) => (oldestFirst ? { gt: value } : { lt: value });
  return { OR: [{ entryDate: past(cursor.entryDate) }, { entryDate: cursor.entryDate, number: past(cursor.number) }] };
};

export async function listGlEntries(db: PrismaClient, organizationId: string, filter: EntryFilter, page: EntryPaging): Promise<EntryPage> {
  const oldestFirst = page.oldestFirst === true;
  const order = oldestFirst ? 'asc' : 'desc';
  const rows = await db.glEntry.findMany({
    where: {
      organizationId,
      ...(filter.from || filter.to ? { entryDate: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) } } : {}),
      ...(filter.kind ? { kind: filter.kind } : {}),
      ...(filter.sourceType ? { sourceType: filter.sourceType } : {}),
      ...(filter.accountId ? { lines: { some: { accountId: filter.accountId } } } : {}),
      ...(page.cursor ? { AND: [pastCursor(page.cursor, oldestFirst)] } : {}),
    },
    orderBy: [{ entryDate: order }, { number: order }],
    take: page.limit + 1,
    include: VIEW,
  });
  const items = rows.slice(0, page.limit).map(toView);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > page.limit && last ? { entryDate: last.entryDate, number: last.number } : null };
}

export async function getGlEntry(db: PrismaClient, organizationId: string, id: string): Promise<GlEntryView | null> {
  const row = await db.glEntry.findFirst({ where: { id, organizationId }, include: VIEW });
  return row ? toView(row) : null;
}

/** MUT-1286: what a hand-written entry reads and writes on the same transaction. */
export function prismaManualTx(tx: Tx): ManualJournalTx {
  return {
    ...prismaJournalTx(tx),
    async entry(organizationId, id) {
      const row = await tx.glEntry.findFirst({ where: { id, organizationId }, include: VIEW });
      return row ? toView(row) : null;
    },
    async ownIds(organizationId, dimension, ids) {
      const args = { where: { organizationId, id: { in: [...ids] } }, select: { id: true } };
      const rows = await { customerId: () => tx.customer.findMany(args), vendorId: () => tx.vendor.findMany(args), projectId: () => tx.project.findMany(args), paymentAccountId: () => tx.paymentAccount.findMany(args) }[dimension]();
      return new Set(rows.map((r) => r.id));
    },
    async linkableAttachments(organizationId, ids) {
      const rows = await tx.attachment.findMany({ where: { organizationId, id: { in: [...ids] }, status: 'READY', deletedAt: null }, select: { id: true, kind: true } });
      return new Set(rows.filter((r) => isLinkableFileKind(r.kind)).map((r) => r.id));
    },
    async linkAttachments(organizationId, entryId, ids) {
      await tx.glEntryAttachment.createMany({ data: ids.map((attachmentId) => ({ entryId, attachmentId, organizationId })) });
    },
    closedYears: (organizationId) => tx.glFiscalYear.findMany({ where: { organizationId }, orderBy: { year: 'asc' } }),
    putYear: async (year) => void (await tx.glFiscalYear.create({ data: year })),
    dropYear: async (organizationId, year) => void (await tx.glFiscalYear.delete({ where: { organizationId_year: { organizationId, year } } })),
    firstYear: async (organizationId) => (await tx.glEntry.aggregate({ where: { organizationId }, _min: { fiscalYear: true } }))._min.fiscalYear,
    async balances(organizationId, to) {
      const rows = await tx.glLine.groupBy({ by: ['accountId'], where: { organizationId, entryDate: { lte: to } }, _sum: { debitMinor: true, creditMinor: true } });
      return rows.map((r) => ({ accountId: r.accountId, balance: (r._sum.debitMinor ?? 0n) - (r._sum.creditMinor ?? 0n) }));
    },
  };
}

const toEvent = (row: Prisma.GlPartnerEventGetPayload<object>): PartnerLedgerEvent => ({ ...row, type: row.type as PartnerEventKind, credential: row.credential as PartnerCredential, answer: row.answer as unknown as EventAnswer });

/** MUT-1290: a partner app's event, its entry and its outbox rows, on the same transaction. */
export function prismaPartnerTx(tx: Tx): PartnerJournalTx {
  const one = async (where: Prisma.GlPartnerEventWhereInput) => {
    const row = await tx.glPartnerEvent.findFirst({ where });
    return row ? toEvent(row) : null;
  };
  return {
    ...prismaJournalTx(tx),
    async entry(organizationId, id) {
      const row = await tx.glEntry.findFirst({ where: { id, organizationId }, include: WITH_LINES });
      return row ? toEntry(row) : null;
    },
    event: (organizationId, provider, eventId) => one({ organizationId, provider, eventId }),
    eventById: (organizationId, id) => one({ organizationId, id }),
    successorOf: (organizationId, id) => one({ organizationId, supersedesId: id }),
    async saveEvent(event) {
      const data = { ...event, payload: event.payload as Prisma.InputJsonValue, answer: event.answer as unknown as Prisma.InputJsonValue };
      await tx.glPartnerEvent.upsert({ where: { id: event.id }, create: data, update: data });
    },
    announce: (event) => recordPartnerEvents(tx, event),
  };
}

/** MUT-1283: what the replay reads and writes on the same transaction. */
export function prismaReplayTx(tx: Tx, posting: Posting): ReplayTx {
  return {
    ...prismaJournalTx(tx),
    posting,
    everyOpeningRecord: async (organizationId) => (await tx.glOpeningRecord.findMany({ where: { organizationId }, orderBy: [{ entryDate: 'asc' }, { id: 'asc' }] })).map(toOpening),
    hasOpeningEntry: async (organizationId) => (await tx.glEntry.count({ where: { organizationId, sourceKey: OPENING_KEY } })) > 0,
    activate: async (organizationId, at) => (await tx.glBooks.updateMany({ where: { organizationId, status: 'REPLAYING' }, data: { status: 'ACTIVE', activatedAt: at } })).count === 1,
  };
}

export async function heldGlPartnerEvents(db: PrismaClient, organizationId: string): Promise<PartnerLedgerEvent[]> {
  return (await db.glPartnerEvent.findMany({ where: { organizationId, status: 'HELD' }, orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }] })).map(toEvent);
}

/** MUT-1287: read through (organizationId, accountId, entryDate); the reports add the lines up. */
export async function glReportLines(db: PrismaClient, organizationId: string, { to, dimension }: ReportFilter): Promise<ReportLine[]> {
  const rows = await db.glLine.findMany({
    where: { organizationId, entryDate: { lte: to }, ...(dimension ? { [dimension.key]: dimension.value } : {}) },
    select: { entryId: true, entryDate: true, lineNo: true, accountId: true, debitMinor: true, creditMinor: true, memo: true, entry: { select: { number: true, kind: true, memo: true, sourceType: true, sourceId: true } } },
  });
  return rows.map(({ entry, memo, ...line }) => ({ ...line, number: entry.number, kind: entry.kind, memo: memo ?? entry.memo, source: entry.sourceType && entry.sourceId ? { type: entry.sourceType, id: entry.sourceId } : null }));
}
