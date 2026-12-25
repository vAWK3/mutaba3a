import { Prisma, type AccountantClientRecord, type PrismaClient } from '@prisma/client';
import { NUMBERING_CATEGORIES, type NumberingCategory, type NumberRange } from '../client-records/numbering.js';
import type { ClientRecord, ClientRecordRepository, DeskKey } from '../client-records/records.js';

/**
 * MUT-1407 (ADR-474): accountant client records and ranges on Postgres. A number is unique per accountant, and per office
 * (MUT-1547), by partial unique indexes.
 */
export function toClientRecord(row: AccountantClientRecord): ClientRecord {
  return {
    accountantUserId: row.accountantUserId,
    officeOrganizationId: row.officeOrganizationId,
    organizationId: row.organizationId,
    clientNumber: row.clientNumber,
    notes: row.notes,
    identitySeenAt: row.identitySeenAt,
    managerUserId: row.managerUserId,
    customerId: row.customerId,
    customerLinkedAt: row.customerLinkedAt,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const isUniqueViolation = (error: unknown): boolean => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** MUT-1547: which rows a desk key reads. */
const deskWhere = (key: DeskKey) => (key.byOffice ? { officeOrganizationId: key.officeId! } : { accountantUserId: key.accountantUserId });
/** One record of the desk: by the office's unique key, else the accountant's primary key. */
const recordWhere = (key: DeskKey, organizationId: string): Prisma.AccountantClientRecordWhereUniqueInput =>
  key.byOffice
    ? { officeOrganizationId_organizationId: { officeOrganizationId: key.officeId!, organizationId } }
    : { accountantUserId_organizationId: { accountantUserId: key.accountantUserId, organizationId } };
/** The office key a write leaves on the row: a known office, else what the row has. */
const officeData = (key: DeskKey) => (key.officeId !== null ? { officeOrganizationId: key.officeId } : {});

export function prismaClientRecords(db: () => PrismaClient): ClientRecordRepository {
  async function holderOf(key: DeskKey, clientNumber: number, exceptOrganizationId: string): Promise<string | null> {
    const row = await db().accountantClientRecord.findFirst({ where: { ...deskWhere(key), clientNumber, NOT: { organizationId: exceptOrganizationId } }, select: { organizationId: true } });
    return row?.organizationId ?? null;
  }

  return {
    get: async (key, organizationId) => {
      const row = await db().accountantClientRecord.findUnique({ where: recordWhere(key, organizationId) });
      return row ? toClientRecord(row) : null;
    },

    listFor: async (key) => (await db().accountantClientRecord.findMany({ where: deskWhere(key) })).map(toClientRecord),

    put: async (key, organizationId, write, expectedVersion, at) => {
      const number = write.clientNumber;
      try {
        return await db().$transaction(async (tx) => {
          const [locked] = key.byOffice
            ? await tx.$queryRaw<AccountantClientRecord[]>`SELECT * FROM "accountant_client_records" WHERE "officeOrganizationId" = ${key.officeId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`
            : await tx.$queryRaw<AccountantClientRecord[]>`SELECT * FROM "accountant_client_records" WHERE "accountantUserId" = ${key.accountantUserId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
          if (expectedVersion === null && locked) return { kind: 'stale' as const, record: toClientRecord(locked) };
          if (expectedVersion !== null && !locked) return { kind: 'not_found' as const };
          if (locked && locked.version !== expectedVersion) return { kind: 'stale' as const, record: toClientRecord(locked) };
          const data = { ...(number !== undefined ? { clientNumber: number } : {}), ...(write.notes !== undefined ? { notes: write.notes } : {}), ...officeData(key), updatedAt: at };
          const row = locked
            ? await tx.accountantClientRecord.update({ where: recordWhere(key, organizationId), data: { ...data, version: { increment: 1 } } })
            : await tx.accountantClientRecord.create({ data: { accountantUserId: key.accountantUserId, organizationId, ...data, createdAt: at } });
          return { kind: locked ? ('updated' as const) : ('created' as const), record: toClientRecord(row) };
        });
      } catch (error) {
        // Two writes raced for one number: the index let one in; the other learns who holds it.
        if (isUniqueViolation(error) && number !== undefined && number !== null) {
          const heldBy = await holderOf(key, number, organizationId);
          if (heldBy) return { kind: 'taken' as const, heldBy };
        }
        throw error;
      }
    },

    markIdentitySeen: async (key, organizationId, at) =>
      toClientRecord(
        await db().accountantClientRecord.upsert({
          where: recordWhere(key, organizationId),
          create: { accountantUserId: key.accountantUserId, organizationId, ...officeData(key), identitySeenAt: at, createdAt: at, updatedAt: at },
          update: { identitySeenAt: at, ...officeData(key) },
        }),
      ),

    setManager: async (key, organizationId, managerUserId, at) =>
      toClientRecord(
        await db().accountantClientRecord.upsert({
          where: recordWhere(key, organizationId),
          create: { accountantUserId: key.accountantUserId, organizationId, ...officeData(key), managerUserId, createdAt: at, updatedAt: at },
          update: { managerUserId, updatedAt: at, ...officeData(key) },
        }),
      ),

    setCustomerLink: async (key, organizationId, customerId, at) => {
      try {
        return await db().$transaction(async (tx) => {
          const current = await tx.accountantClientRecord.findUnique({ where: recordWhere(key, organizationId), select: { customerLinkedAt: true } });
          const linkedAt = current?.customerLinkedAt ?? at;
          const row = await tx.accountantClientRecord.upsert({
            where: recordWhere(key, organizationId),
            create: { accountantUserId: key.accountantUserId, organizationId, ...officeData(key), customerId, customerLinkedAt: linkedAt, createdAt: at, updatedAt: at },
            update: { customerId, customerLinkedAt: linkedAt, updatedAt: at, ...officeData(key) },
          });
          return { kind: 'set' as const, record: toClientRecord(row) };
        });
      } catch (error) {
        // The customer is another client's in this office (the per-office unique index).
        if (isUniqueViolation(error) && customerId !== null && key.officeId !== null) {
          const holder = await db().accountantClientRecord.findFirst({ where: { officeOrganizationId: key.officeId, customerId, NOT: { organizationId } }, select: { organizationId: true } });
          if (holder) return { kind: 'taken' as const, heldBy: holder.organizationId };
        }
        throw error;
      }
    },

    clientsOfCustomers: async (officeId, customerIds) => {
      if (customerIds.length === 0) return new Map();
      const rows = await db().accountantClientRecord.findMany({ where: { officeOrganizationId: officeId, customerId: { in: [...customerIds] } }, select: { customerId: true, organizationId: true } });
      return new Map(rows.map((r) => [r.customerId as string, r.organizationId]));
    },

    managedBy: async (officeId, userId) =>
      (await db().accountantClientRecord.findMany({ where: { officeOrganizationId: officeId, managerUserId: userId }, select: { organizationId: true } })).map((r) => r.organizationId),

    reassignManager: async (officeId, fromUserId, toUserId, at) =>
      (await db().accountantClientRecord.updateMany({ where: { officeOrganizationId: officeId, managerUserId: fromUserId }, data: { managerUserId: toUserId, updatedAt: at } })).count,

    dropMember: async (officeId, userId) => {
      await db().$transaction([
        db().accountantClientRecord.updateMany({ where: { officeOrganizationId: officeId, managerUserId: userId }, data: { managerUserId: null } }),
        db().officeMemberScope.deleteMany({ where: { officeOrganizationId: officeId, userId } }),
      ]);
    },

    allClientsOf: async (officeId, userId) =>
      (await db().officeMemberScope.findUnique({ where: { officeOrganizationId_userId: { officeOrganizationId: officeId, userId } }, select: { allClients: true } }))?.allClients ?? false,

    setAllClients: async (officeId, userId, allClients, at) => {
      await db().officeMemberScope.upsert({
        where: { officeOrganizationId_userId: { officeOrganizationId: officeId, userId } },
        create: { officeOrganizationId: officeId, userId, allClients, updatedAt: at },
        update: { allClients, updatedAt: at },
      });
    },

    payrollAllowed: async (officeId, userId) =>
      (await db().officeMemberScope.findUnique({ where: { officeOrganizationId_userId: { officeOrganizationId: officeId, userId } }, select: { payroll: true } }))?.payroll ?? false,

    setPayrollAllowed: async (officeId, userId, payroll, at) => {
      await db().officeMemberScope.upsert({
        where: { officeOrganizationId_userId: { officeOrganizationId: officeId, userId } },
        create: { officeOrganizationId: officeId, userId, payroll, updatedAt: at },
        update: { payroll, updatedAt: at },
      });
    },

    payrollAllowedIn: async (officeId) =>
      (await db().officeMemberScope.findMany({ where: { officeOrganizationId: officeId, payroll: true }, select: { userId: true } })).map((r) => r.userId),

    rangesOf: async (key) => {
      const rows = await db().accountantNumberingRange.findMany({ where: deskWhere(key) });
      const known = new Set<string>(NUMBERING_CATEGORIES);
      return new Map<NumberingCategory, NumberRange>(rows.filter((r) => known.has(r.category)).map((r) => [r.category as NumberingCategory, { start: r.rangeStart, end: r.rangeEnd }]));
    },

    setRanges: async (key, ranges, at) => {
      await db().$transaction(
        NUMBERING_CATEGORIES.map((category) => {
          const span = { rangeStart: ranges[category].start, rangeEnd: ranges[category].end, updatedAt: at };
          return db().accountantNumberingRange.upsert({
            where: key.byOffice ? { officeOrganizationId_category: { officeOrganizationId: key.officeId!, category } } : { accountantUserId_category: { accountantUserId: key.accountantUserId, category } },
            create: { accountantUserId: key.accountantUserId, category, ...officeData(key), ...span },
            update: { ...officeData(key), ...span },
          });
        }),
      );
    },
  };
}
