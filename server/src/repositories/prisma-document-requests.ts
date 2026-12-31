import { randomUUID } from 'node:crypto';
import { Prisma, type Attachment, type DocumentRequest, type DocumentRequestFile, type MakhzanEvent, type PrismaClient } from '@prisma/client';
import { EMPTY_SNAPSHOT, isHeld, isOpen, mayRemindInApp, remindedInApp, snapshotAfter, type DocumentRequestRecord, type DocumentRequestRepository, type MakhzanEventRecord, type RequestCounts, type RequestFileRecord, type RequestFileState, type RequestSnapshot, type RequestStatus } from '../document-requests/records.js';
import { toPaper } from './prisma-business-papers.js';
import { papersChanged } from './prisma-paper-copies.js';
import type { AttachmentRecord } from './ports.js';

const FILE_KIND = 'REQUESTED_DOCUMENT' as const;
const LIVE = { replacedAt: null, deletedAt: null } as const;
const isUnique = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

export const toRequest = (row: DocumentRequest): DocumentRequestRecord => ({ ...row, status: row.status as RequestStatus, snapshot: { ...EMPTY_SNAPSHOT, ...(row.snapshot as unknown as Partial<RequestSnapshot>) } });
const toFile = (row: DocumentRequestFile): RequestFileRecord => ({ ...row, state: row.state as RequestFileState });
const toEvent = (row: MakhzanEvent): MakhzanEventRecord => ({ ...row });
const toAttachment = (row: Attachment): AttachmentRecord => row as unknown as AttachmentRecord;
const json = (snapshot: RequestSnapshot) => snapshot as unknown as Prisma.InputJsonValue;

/** MUT-2398 (ADR-774): document requests on Postgres. Each change that must not half-happen is one transaction. */
export function prismaDocumentRequests(db: () => PrismaClient): DocumentRequestRepository {
  return {
    start: async (input) => {
      await db().documentRequest.createMany({ data: [{ ...input, status: 'SENDING', snapshot: json(EMPTY_SNAPSHOT) }], skipDuplicates: true });
      const row = await db().documentRequest.findFirst({ where: { id: input.id, organizationId: input.organizationId, askingOrganizationId: input.askingOrganizationId } });
      return row ? toRequest(row) : null;
    },
    abandon: async (organizationId, id) => void (await db().documentRequest.deleteMany({ where: { id, organizationId, status: 'SENDING' } })),
    get: async (organizationId, askingOrganizationId, id) => {
      const row = await db().documentRequest.findFirst({ where: { id, organizationId, askingOrganizationId } });
      return row ? toRequest(row) : null;
    },
    listFor: async (organizationId, askingOrganizationId, limit) =>
      (await db().documentRequest.findMany({ where: { organizationId, askingOrganizationId, status: { not: 'SENDING' } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit })).map(toRequest),
    listForClient: async (organizationId, askingOrganizationIds, since, limit) =>
      askingOrganizationIds.length === 0
        ? []
        : (
            await db().documentRequest.findMany({
              where: { organizationId, askingOrganizationId: { in: [...askingOrganizationIds] }, OR: [{ status: { in: ['PENDING', 'IN_PROGRESS'] } }, { status: { in: ['COMPLETED', 'DECLINED', 'CANCELLED'] }, readAt: { gte: since } }] },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: limit,
            })
          ).map(toRequest),
    getForClient: async (organizationId, id) => {
      const row = await db().documentRequest.findFirst({ where: { id, organizationId, status: { not: 'SENDING' } } });
      return row ? toRequest(row) : null;
    },
    counts: async (askingOrganizationId, organizationIds, today) => {
      if (organizationIds.length === 0) return [];
      return db().$queryRaw<RequestCounts[]>`
        SELECT "organizationId"::text AS "organizationId",
          (count(*) FILTER (WHERE "status" IN ('PENDING', 'IN_PROGRESS')))::int AS "open",
          (count(*) FILTER (WHERE "status" IN ('PENDING', 'IN_PROGRESS') AND "dueOn" < ${today}))::int AS "overdue",
          (count(*) FILTER (WHERE "status" = 'COMPLETED'))::int AS "completed",
          (count(*) FILTER (WHERE "status" = 'DECLINED'))::int AS "declined",
          (count(*) FILTER (WHERE "status" IN ('PENDING', 'IN_PROGRESS') AND "mailFailed"))::int AS "notDelivered"
        FROM "document_requests"
        WHERE "askingOrganizationId" = ${askingOrganizationId}::uuid AND "organizationId" = ANY(${[...organizationIds]}::uuid[]) AND "status" <> 'SENDING'
        GROUP BY "organizationId" ORDER BY "organizationId"`;
    },
    findByMakhzanId: async (askingOrganizationId, makhzanId) => {
      const row = await db().documentRequest.findFirst({ where: { makhzanId, askingOrganizationId } });
      return row ? toRequest(row) : null;
    },
    applyReading: async ({ id, askingOrganizationId, reading, at }) =>
      db().$transaction(async (tx) => {
        const { snapshot: read, ...columns } = reading;
        // Locked first, so what is news to the client is decided against what was really kept.
        await tx.$queryRaw`SELECT 1 FROM "document_requests" WHERE "id" = ${id}::uuid FOR UPDATE`;
        const before = await tx.documentRequest.findUnique({ where: { id } });
        if (!before) return null;
        const was = toRequest(before);
        const { snapshot, news, officeNews } = snapshotAfter(was, reading, at);
        const { count } = await tx.documentRequest.updateMany({
          where: { id, askingOrganizationId, version: { lte: reading.version }, OR: [{ makhzanId: null }, { makhzanId: reading.makhzanId }] },
          data: { ...columns, snapshot: json(snapshot), readAt: at },
        });
        if (count === 0) return null;
        const row = await tx.documentRequest.findUniqueOrThrow({ where: { id } });
        const held = read.items.filter(isHeld).map((item) => ({ itemId: item.id, submission: item.submission }));
        if (held.length > 0) {
          await tx.documentRequestFile.createMany({
            data: held.map((h) => ({ id: randomUUID(), organizationId: row.organizationId, requestId: id, ...h, state: 'WANTED', nextTryAt: at, createdAt: at })),
            skipDuplicates: true,
          });
        }
        await tx.documentRequestFile.updateMany({ where: { requestId: id, state: 'WANTED', ...(held.length > 0 ? { NOT: { OR: held } } : {}) }, data: { state: 'GONE' } });
        if (was.status === 'SENDING') {
          await tx.documentRequest.updateMany({ where: { organizationId: row.organizationId, askingOrganizationId, status: 'DECLINED', declineSeenAt: null, id: { not: id } }, data: { declineSeenAt: at } });
        }
        return { request: toRequest(row), was: was.status, news, officeNews };
      }),
    remindInApp: async ({ organizationId, askingOrganizationId, id, at }) =>
      db().$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "document_requests" WHERE "id" = ${id}::uuid FOR UPDATE`;
        const row = await tx.documentRequest.findFirst({ where: { id, organizationId, askingOrganizationId } });
        if (!row) return null;
        const { status, snapshot } = toRequest(row);
        if (!isOpen(status) || !mayRemindInApp(snapshot, at)) return null;
        return toRequest(await tx.documentRequest.update({ where: { id }, data: { snapshot: json({ ...snapshot, ...remindedInApp(at) }) } }));
      }),
    waitingForOffice: async (clients, limit) => {
      if (clients.length === 0) return [];
      const rows = await db().$queryRaw<Array<DocumentRequest & { toReview: number; toReviewSince: Date | null }>>`
        SELECT r.*, f."toReview", f."toReviewSince"
        FROM unnest(${clients.map((c) => c.organizationId)}::uuid[], ${clients.map((c) => c.askingOrganizationId)}::uuid[]) AS mine("client", "office")
        JOIN "document_requests" r ON r."organizationId" = mine."client" AND r."askingOrganizationId" = mine."office"
        CROSS JOIN LATERAL (
          SELECT (count(*))::int AS "toReview", min(x."createdAt") AS "toReviewSince"
          FROM "document_request_files" x
          JOIN "attachments" a ON a."id" = x."id" AND a."deletedAt" IS NULL AND a."scanStatus"::text NOT IN ('INFECTED', 'FAILED')
          WHERE x."requestId" = r."id" AND x."state" = 'STORED' AND x."firstOpenedAt" IS NULL AND x."paperId" IS NULL
            AND EXISTS (
              SELECT 1 FROM jsonb_array_elements(r."snapshot"->'items') i
              WHERE i->>'id' = x."itemId"::text AND (i->>'submission')::int = x."submission" AND i->>'status' IN ('SUBMITTED', 'SIGNED')
            )
        ) f
        WHERE r."status" <> 'SENDING'
          AND (f."toReview" > 0 OR (r."status" = 'DECLINED' AND r."declineSeenAt" IS NULL) OR (r."status" IN ('PENDING', 'IN_PROGRESS') AND r."mailFailed"))
        ORDER BY r."createdAt", r."id" LIMIT ${limit}`;
      return rows.map(({ toReview, toReviewSince, ...row }) => ({ request: toRequest(row), toReview, toReviewSince }));
    },
    markFileOpened: async ({ organizationId, fileId, at }) => void (await db().documentRequestFile.updateMany({ where: { id: fileId, organizationId, state: 'STORED', firstOpenedAt: null }, data: { firstOpenedAt: at } })),
    markDeclineSeen: async ({ organizationId, askingOrganizationId, id, at }) =>
      void (await db().documentRequest.updateMany({ where: { id, organizationId, askingOrganizationId, status: 'DECLINED', declineSeenAt: null }, data: { declineSeenAt: at } })),
    filesOf: async (organizationId, requestId) => {
      const files = await db().documentRequestFile.findMany({ where: { organizationId, requestId }, orderBy: [{ itemId: 'asc' }, { submission: 'asc' }] });
      if (files.length === 0) return [];
      const rows = await db().attachment.findMany({ where: { id: { in: files.map((f) => f.id) }, organizationId, kind: FILE_KIND, deletedAt: null } });
      const byId = new Map(rows.map((a) => [a.id, toAttachment(a)]));
      return files.map((f) => ({ file: toFile(f), attachment: byId.get(f.id) ?? null }));
    },
    claimFile: async (at, leaseMs) => {
      const taken = await db().$queryRaw<Array<{ id: string }>>`
        UPDATE "document_request_files" SET "tries" = "tries" + 1, "nextTryAt" = ${new Date(at.getTime() + leaseMs)}
        WHERE "id" = (SELECT "id" FROM "document_request_files" WHERE "state" = 'WANTED' AND "nextTryAt" <= ${at} ORDER BY "nextTryAt", "id" LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING "id"::text AS "id"`;
      const row = taken[0] ? await db().documentRequestFile.findUnique({ where: { id: taken[0].id }, include: { request: true } }) : null;
      if (!row) return null;
      const { request, ...file } = row;
      return { file: toFile(file), request: toRequest(request) };
    },
    storeFile: async ({ id, tries, at, generation, ...file }) =>
      db().$transaction(async (tx) => {
        const { count } = await tx.documentRequestFile.updateMany({ where: { id, tries, state: 'WANTED' }, data: { state: 'STORED' } });
        if (count === 0) return false;
        const { organizationId } = await tx.documentRequestFile.findUniqueOrThrow({ where: { id } });
        await tx.attachment.create({ data: { id, organizationId, kind: FILE_KIND, ...file, status: 'READY', objectGeneration: generation, createdAt: at, completedAt: at } });
        return true;
      }),
    settleFile: async ({ id, tries, result }) =>
      void (await db().documentRequestFile.updateMany({ where: { id, tries, state: 'WANTED' }, data: 'state' in result ? { state: result.state } : { nextTryAt: result.retryAt } })),
    addToPapers: async (input) => {
      const { organizationId, kind, expectedPaperId, at } = input;
      try {
        return await db().$transaction(async (tx) => {
          const from = await tx.documentRequestFile.updateMany({ where: { id: input.requestFileId, organizationId, state: 'STORED' }, data: { paperId: input.paperId } });
          if (from.count === 0) return { kind: 'changed' as const };
          if (expectedPaperId === null) {
            if ((await tx.businessPaper.count({ where: { organizationId, kind, ...LIVE } })) > 0) throw new PaperChanged();
          } else {
            const { count } = await tx.businessPaper.updateMany({ where: { id: expectedPaperId, organizationId, kind, ...LIVE }, data: { replacedAt: at, updatedAt: at } });
            if (count === 0) throw new PaperChanged();
          }
          const { generation, ...file } = input.file;
          await tx.attachment.create({ data: { ...file, organizationId, kind: 'BUSINESS_PAPER', status: 'READY', objectGeneration: generation, requestId: input.requestId, createdAt: at, completedAt: at } });
          const row = await tx.businessPaper.create({ data: { id: input.paperId, organizationId, kind, attachmentId: file.id, issuedOn: null, expiresOn: null, createdByUserId: input.userId, createdAt: at, updatedAt: at } });
          await papersChanged(tx, [...(expectedPaperId === null ? [] : [expectedPaperId]), row.id], at);
          return { kind: 'added' as const, paper: toPaper(row), replaced: expectedPaperId !== null };
        });
      } catch (err) {
        // The one-current index decides between two at once: the loser saves nothing.
        if (err instanceof PaperChanged || isUnique(err)) return { kind: 'changed' };
        throw err;
      }
    },
    takeEvent: async (event, at) => (await db().makhzanEvent.createMany({ data: [{ ...event, receivedAt: at, nextTryAt: at }], skipDuplicates: true })).count === 1,
    claimEvent: async (at, leaseMs) => {
      const taken = await db().$queryRaw<Array<{ id: string }>>`
        UPDATE "makhzan_events" SET "tries" = "tries" + 1, "nextTryAt" = ${new Date(at.getTime() + leaseMs)}
        WHERE "id" = (SELECT "id" FROM "makhzan_events" WHERE "doneAt" IS NULL AND "nextTryAt" <= ${at} ORDER BY "nextTryAt", "id" LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING "id"::text AS "id"`;
      const row = taken[0] ? await db().makhzanEvent.findUnique({ where: { id: taken[0].id } }) : null;
      return row ? toEvent(row) : null;
    },
    settleEvent: async ({ id, tries, result }) =>
      void (await db().makhzanEvent.updateMany({ where: { id, tries, doneAt: null }, data: 'doneAt' in result ? { doneAt: result.doneAt } : { nextTryAt: result.retryAt } })),
    pruneEvents: async (before) => (await db().makhzanEvent.deleteMany({ where: { doneAt: { not: null }, receivedAt: { lt: before } } })).count,
    dropUnsent: async (before) => (await db().documentRequest.deleteMany({ where: { status: 'SENDING', createdAt: { lt: before } } })).count,
    dropOrphans: async (_at, limit) =>
      db().$transaction(async (tx) => {
        const orphans = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT r."id"::text AS "id" FROM "document_requests" r WHERE NOT EXISTS (SELECT 1 FROM "organizations" o WHERE o."id" = r."askingOrganizationId") LIMIT ${limit}`;
        if (orphans.length === 0) return [];
        const ids = orphans.map((o) => o.id);
        const files = await tx.documentRequestFile.findMany({ where: { requestId: { in: ids } }, select: { id: true } });
        const where = { id: { in: files.map((f) => f.id) }, kind: FILE_KIND };
        const attachments = await tx.attachment.findMany({ where, select: { storageKey: true } });
        await tx.attachment.deleteMany({ where });
        await tx.documentRequest.deleteMany({ where: { id: { in: ids } } });
        return attachments.map((a) => a.storageKey);
      }),
  };
}

/** Thrown inside the transaction so that everything in it is undone. */
class PaperChanged extends Error {}
