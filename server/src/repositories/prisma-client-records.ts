import { Prisma, type AccountantClientRecord, type PrismaClient } from '@prisma/client';
import { NUMBERING_CATEGORIES, type NumberingCategory, type NumberRange } from '../client-records/numbering.js';
import type { ClientRecord, ClientRecordRepository } from '../client-records/records.js';

/** MUT-1407 (ADR-474): accountant client records and ranges on Postgres. A number is unique per accountant by a partial unique index. */
export function toClientRecord(row: AccountantClientRecord): ClientRecord {
  return {
    accountantUserId: row.accountantUserId,
    organizationId: row.organizationId,
    clientNumber: row.clientNumber,
    notes: row.notes,
    identitySeenAt: row.identitySeenAt,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const isUniqueViolation = (error: unknown): boolean => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

export function prismaClientRecords(db: () => PrismaClient): ClientRecordRepository {
  async function holderOf(accountantUserId: string, clientNumber: number, exceptOrganizationId: string): Promise<string | null> {
    const row = await db().accountantClientRecord.findFirst({ where: { accountantUserId, clientNumber, NOT: { organizationId: exceptOrganizationId } }, select: { organizationId: true } });
    return row?.organizationId ?? null;
  }

  return {
    get: async (accountantUserId, organizationId) => {
      const row = await db().accountantClientRecord.findUnique({ where: { accountantUserId_organizationId: { accountantUserId, organizationId } } });
      return row ? toClientRecord(row) : null;
    },

    listFor: async (accountantUserId) => (await db().accountantClientRecord.findMany({ where: { accountantUserId } })).map(toClientRecord),

    put: async (accountantUserId, organizationId, write, expectedVersion, at) => {
      const number = write.clientNumber;
      try {
        return await db().$transaction(async (tx) => {
          const [locked] = await tx.$queryRaw<AccountantClientRecord[]>`SELECT * FROM "accountant_client_records" WHERE "accountantUserId" = ${accountantUserId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
          if (expectedVersion === null && locked) return { kind: 'stale' as const, record: toClientRecord(locked) };
          if (expectedVersion !== null && !locked) return { kind: 'not_found' as const };
          if (locked && locked.version !== expectedVersion) return { kind: 'stale' as const, record: toClientRecord(locked) };
          const data = { ...(number !== undefined ? { clientNumber: number } : {}), ...(write.notes !== undefined ? { notes: write.notes } : {}), updatedAt: at };
          const row = locked
            ? await tx.accountantClientRecord.update({ where: { accountantUserId_organizationId: { accountantUserId, organizationId } }, data: { ...data, version: { increment: 1 } } })
            : await tx.accountantClientRecord.create({ data: { accountantUserId, organizationId, ...data, createdAt: at } });
          return { kind: locked ? ('updated' as const) : ('created' as const), record: toClientRecord(row) };
        });
      } catch (error) {
        // Two writes raced for one number: the index let one in; the other learns who holds it.
        if (isUniqueViolation(error) && number !== undefined && number !== null) {
          const heldBy = await holderOf(accountantUserId, number, organizationId);
          if (heldBy) return { kind: 'taken' as const, heldBy };
        }
        throw error;
      }
    },

    markIdentitySeen: async (accountantUserId, organizationId, at) =>
      toClientRecord(
        await db().accountantClientRecord.upsert({
          where: { accountantUserId_organizationId: { accountantUserId, organizationId } },
          create: { accountantUserId, organizationId, identitySeenAt: at, createdAt: at, updatedAt: at },
          update: { identitySeenAt: at },
        }),
      ),

    rangesOf: async (accountantUserId) => {
      const rows = await db().accountantNumberingRange.findMany({ where: { accountantUserId } });
      const known = new Set<string>(NUMBERING_CATEGORIES);
      return new Map<NumberingCategory, NumberRange>(rows.filter((r) => known.has(r.category)).map((r) => [r.category as NumberingCategory, { start: r.rangeStart, end: r.rangeEnd }]));
    },

    setRanges: async (accountantUserId, ranges, at) => {
      await db().$transaction(
        NUMBERING_CATEGORIES.map((category) =>
          db().accountantNumberingRange.upsert({
            where: { accountantUserId_category: { accountantUserId, category } },
            create: { accountantUserId, category, rangeStart: ranges[category].start, rangeEnd: ranges[category].end, updatedAt: at },
            update: { rangeStart: ranges[category].start, rangeEnd: ranges[category].end, updatedAt: at },
          }),
        ),
      );
    },
  };
}
