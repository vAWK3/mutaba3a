import { Prisma, type DocumentRequest, type DocumentRequestList, type DocumentRequestBatch, type DocumentRequestBatchClient, type PrismaClient } from '@prisma/client';
import { listNameKey, MAX_LISTS, type AskedDocument, type DocumentRequestBatchRepository, type HeldReason, type NotSentReason, type RequestListRecord, type BatchClientRecord, type BatchClientState, type BatchLanguage, type BatchRecord } from '../document-requests/batches.js';
import { toRequest } from './prisma-document-requests.js';

const isUnique = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
const json = (documents: readonly unknown[]) => documents as unknown as Prisma.InputJsonValue;
const toList = ({ id, organizationId, name, documents, createdByUserId, createdAt, updatedAt }: DocumentRequestList): RequestListRecord => ({ id, organizationId, name, documents: documents as unknown as AskedDocument[], createdByUserId, createdAt, updatedAt });
const toBatch = ({ documents, heldReason, ...row }: DocumentRequestBatch): BatchRecord => ({ ...row, documents: documents as unknown as BatchRecord['documents'], heldReason: heldReason as HeldReason | null });
const toClient = (row: DocumentRequestBatchClient): BatchClientRecord => ({ ...row, language: row.language as BatchLanguage, state: row.state as BatchClientState, reason: row.reason as NotSentReason | null });
const requests = (rows: DocumentRequest[]) => rows.map(toRequest);

/** MUT-2689 (ADR-802): saved document lists and batches on Postgres. */
export function prismaDocumentRequestBatches(db: () => PrismaClient): DocumentRequestBatchRepository {
  return {
    listsOf: async (organizationId) => (await db().documentRequestList.findMany({ where: { organizationId }, orderBy: [{ nameKey: 'asc' }, { id: 'asc' }] })).map(toList),
    getList: async (organizationId, id) => {
      const row = await db().documentRequestList.findFirst({ where: { id, organizationId } });
      return row ? toList(row) : null;
    },
    createList: async ({ documents, ...list }) => {
      try {
        return await db().$transaction(async (tx) => {
          // One at a time per office, so two at once never pass the cap together.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`document_request_lists:${list.organizationId}`}))`;
          const there = await tx.documentRequestList.findFirst({ where: { id: list.id, organizationId: list.organizationId } });
          if (there) return { kind: 'saved' as const, list: toList(there) };
          if ((await tx.documentRequestList.count({ where: { organizationId: list.organizationId } })) >= MAX_LISTS) return { kind: 'full' as const };
          return { kind: 'saved' as const, list: toList(await tx.documentRequestList.create({ data: { ...list, nameKey: listNameKey(list.name), documents: json(documents) } })) };
        });
      } catch (err) {
        if (isUnique(err)) return { kind: 'taken' };
        throw err;
      }
    },
    updateList: async (organizationId, id, { name, documents }, at) => {
      try {
        const { count } = await db().documentRequestList.updateMany({ where: { id, organizationId }, data: { updatedAt: at, ...(name === undefined ? {} : { name, nameKey: listNameKey(name) }), ...(documents ? { documents: json(documents) } : {}) } });
        const row = count > 0 ? await db().documentRequestList.findFirst({ where: { id, organizationId } }) : null;
        return row ? { kind: 'saved', list: toList(row) } : { kind: 'missing' };
      } catch (err) {
        if (isUnique(err)) return { kind: 'taken' };
        throw err;
      }
    },
    deleteList: async (organizationId, id) => (await db().documentRequestList.deleteMany({ where: { id, organizationId } })).count > 0,

    create: async ({ documents, ...batch }, clients) => {
      const found = () => db().documentRequestBatch.findFirst({ where: { id: batch.id, organizationId: batch.organizationId } });
      try {
        await db().$transaction([
          db().documentRequestBatch.create({ data: { ...batch, documents: json(documents) } }),
          db().documentRequestBatchClient.createMany({ data: clients.map((c) => ({ ...c })) }),
        ]);
      } catch (err) {
        if (!isUnique(err)) throw err;
      }
      const row = await found();
      return row ? toBatch(row) : null;
    },
    get: async (organizationId, id) => {
      const row = await db().documentRequestBatch.findFirst({ where: { id, organizationId } });
      return row ? toBatch(row) : null;
    },
    clientsOf: async (organizationId, id) => (await db().documentRequestBatchClient.findMany({ where: { batchId: id, batch: { organizationId } }, orderBy: { position: 'asc' } })).map(toClient),
    list: async (organizationId, clientIds, { before, limit }) =>
      clientIds.length === 0
        ? []
        : (
            await db().documentRequestBatch.findMany({
              where: { organizationId, clients: { some: { organizationId: { in: [...clientIds] } } }, ...(before ? { OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }] } : {}) },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: limit,
            })
          ).map(toBatch),
    nextWaiting: async (id) => {
      const row = await db().documentRequestBatchClient.findFirst({ where: { batchId: id, state: 'WAITING' }, orderBy: { position: 'asc' } });
      return row ? toClient(row) : null;
    },
    settle: async (id, clientId, result) =>
      (await db().documentRequestBatchClient.updateMany({ where: { batchId: id, organizationId: clientId, state: 'WAITING' }, data: { state: result.state, reason: result.state === 'NOT_SENT' ? result.reason : null } })).count > 0,
    hold: async (id, heldReason) => void (await db().documentRequestBatch.updateMany({ where: { id }, data: { heldReason } })),
    again: async (organizationId, id, clientIds, userId) =>
      db().$transaction(async (tx) => {
        const { count } = await tx.documentRequestBatchClient.updateMany({ where: { batchId: id, batch: { organizationId }, organizationId: { in: [...clientIds] }, state: { in: ['WAITING', 'NOT_SENT'] } }, data: { state: 'WAITING', reason: null, userId } });
        if (count > 0) await tx.documentRequestBatch.updateMany({ where: { id, organizationId }, data: { heldReason: null } });
        return count;
      }),
    requestsOf: async (organizationId, ids) => (ids.length === 0 ? [] : requests(await db().documentRequest.findMany({ where: { id: { in: [...ids] }, askingOrganizationId: organizationId, status: { not: 'SENDING' } } }))),
    openRequests: async (organizationId, clientIds) =>
      clientIds.length === 0 ? [] : requests(await db().documentRequest.findMany({ where: { askingOrganizationId: organizationId, organizationId: { in: [...clientIds] }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })),
  };
}
