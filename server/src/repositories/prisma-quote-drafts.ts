import type { Prisma, PrismaClient, QuoteDraft } from '@prisma/client';
import type { JsonObject, QuoteDraftRecord, QuoteDraftRepository } from './ports.js';

const toDraft = (row: QuoteDraft): QuoteDraftRecord => ({ ...row, body: row.body as JsonObject });

/** MUT-2545 (ADR-764): quotes not sent yet, on Postgres. An update is one conditional statement on the version it expects. */
export function prismaQuoteDrafts(db: () => PrismaClient): QuoteDraftRepository {
  const get: QuoteDraftRepository['get'] = async (organizationId, id) => {
    const row = await db().quoteDraft.findFirst({ where: { id, organizationId } });
    return row ? toDraft(row) : null;
  };
  return {
    get,
    create: async (record) => toDraft(await db().quoteDraft.create({ data: { ...record, body: record.body as Prisma.InputJsonValue, updatedAt: record.createdAt } })),
    list: async (organizationId) => (await db().quoteDraft.findMany({ where: { organizationId }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] })).map(toDraft),
    update: async (organizationId, id, patch, at, expectedVersion) => {
      const { count } = await db().quoteDraft.updateMany({
        where: { id, organizationId, version: expectedVersion },
        data: { ...patch, body: patch.body as Prisma.InputJsonValue, version: { increment: 1 }, updatedAt: at },
      });
      const draft = await get(organizationId, id);
      if (!draft) return { kind: 'not_found' };
      return { kind: count === 1 ? 'updated' : 'version_mismatch', draft };
    },
    remove: async (organizationId, id) => (await db().quoteDraft.deleteMany({ where: { id, organizationId } })).count > 0,
  };
}
