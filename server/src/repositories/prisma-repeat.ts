import type { Prisma, PrismaClient, RepeatOccurrence, RepeatSchedule } from '@prisma/client';
import type { JsonObject, RepeatOccurrenceRecord, RepeatScheduleRecord, RepeatScheduleRepository } from './ports.js';

function toSchedule(row: RepeatSchedule): RepeatScheduleRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    customerId: row.customerId,
    docType: row.docType,
    currency: row.currency,
    language: row.language,
    body: row.body as JsonObject,
    customerOrderRef: row.customerOrderRef,
    interval: row.interval,
    day: row.day,
    firstDate: row.firstDate,
    endKind: row.endKind === 'DATE' ? 'DATE' : row.endKind === 'COUNT' ? 'COUNT' : 'NONE',
    endDate: row.endDate,
    endCount: row.endCount,
    dueFrom: row.dueFrom,
    pausedAt: row.pausedAt,
    pausedReason: row.pausedReason,
    endedAt: row.endedAt,
    fromDocumentId: row.fromDocumentId,
    version: row.version,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const toOccurrence = (row: RepeatOccurrence): RepeatOccurrenceRecord => ({ scheduleId: row.scheduleId, organizationId: row.organizationId, date: row.date, documentId: row.documentId, skippedAt: row.skippedAt, createdAt: row.createdAt });

/** MUT-2008 (ADR-657): repeat schedules on Postgres. An update is one conditional statement on the version it expects. */
export function prismaRepeatSchedules(db: () => PrismaClient): RepeatScheduleRepository {
  return {
    create: async (record) => toSchedule(await db().repeatSchedule.create({ data: { ...record, body: record.body as Prisma.InputJsonValue, updatedAt: record.createdAt } })),
    get: async (organizationId, id) => {
      const row = await db().repeatSchedule.findFirst({ where: { id, organizationId } });
      return row ? toSchedule(row) : null;
    },
    list: async (organizationId, filter) =>
      (await db().repeatSchedule.findMany({ where: { organizationId, ...(filter.customerId ? { customerId: filter.customerId } : {}), ...(filter.withEnded ? {} : { endedAt: null }) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })).map(toSchedule),
    update: async (organizationId, id, patch, at, expectedVersion) => {
      const data = { ...patch, ...(patch.body ? { body: patch.body as Prisma.InputJsonValue } : {}), version: { increment: 1 }, updatedAt: at };
      const { count } = await db().repeatSchedule.updateMany({ where: { id, organizationId, ...(expectedVersion !== null ? { version: expectedVersion } : {}) }, data });
      const row = await db().repeatSchedule.findFirst({ where: { id, organizationId } });
      if (!row) return { kind: 'not_found' };
      return count === 1 ? { kind: 'updated', schedule: toSchedule(row) } : { kind: 'version_mismatch', schedule: toSchedule(row) };
    },
    occurrencesOf: async (organizationId, scheduleIds) => {
      const out = new Map<string, RepeatOccurrenceRecord[]>();
      if (scheduleIds.length === 0) return out;
      for (const row of await db().repeatOccurrence.findMany({ where: { organizationId, scheduleId: { in: [...scheduleIds] } } })) out.set(row.scheduleId, [...(out.get(row.scheduleId) ?? []), toOccurrence(row)]);
      return out;
    },
    skip: async (input) => {
      await db().$executeRaw`
        INSERT INTO "repeat_occurrences" ("scheduleId", "organizationId", "date", "skippedAt", "createdAt")
        VALUES (${input.scheduleId}::uuid, ${input.organizationId}::uuid, ${input.date}, ${input.at}, ${input.at})
        ON CONFLICT ("scheduleId", "date") DO NOTHING`;
      const row = await db().repeatOccurrence.findUnique({ where: { scheduleId_date: { scheduleId: input.scheduleId, date: input.date } } });
      return row?.documentId ? { kind: 'issued', documentId: row.documentId } : { kind: 'skipped' };
    },
  };
}

/**
 * MUT-2008: inside the issue's transaction, after the document row: the occurrence becomes issued (a skipped one too).
 * Answers the document it already had when another issue took the date first (the caller rolls the issue back).
 */
export async function recordRepeatIssueTx(tx: Prisma.TransactionClient, input: { organizationId: string; scheduleId: string; date: string; documentId: string; at: Date }): Promise<string | null> {
  const written = await tx.$executeRaw`
    INSERT INTO "repeat_occurrences" ("scheduleId", "organizationId", "date", "documentId", "createdAt")
    VALUES (${input.scheduleId}::uuid, ${input.organizationId}::uuid, ${input.date}, ${input.documentId}::uuid, ${input.at})
    ON CONFLICT ("scheduleId", "date") DO UPDATE SET "documentId" = EXCLUDED."documentId", "skippedAt" = NULL
    WHERE "repeat_occurrences"."documentId" IS NULL`;
  if (written === 1) return null;
  const row = await tx.repeatOccurrence.findUnique({ where: { scheduleId_date: { scheduleId: input.scheduleId, date: input.date } } });
  return row?.documentId ?? input.documentId;
}
