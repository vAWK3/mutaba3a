import { Prisma, type OwnWithdrawal, type PrismaClient } from '@prisma/client';
import type { OwnWithdrawalRecord, OwnWithdrawalRepository, WithdrawalRange, WithdrawalSide, WithdrawalWrittenOn } from './ports.js';

/** MUT-2452 (ADR-750 d5): Pay yourself on Postgres. Exported for the records export, which reads the same rows. */
export const toOwnWithdrawal = (r: OwnWithdrawal): OwnWithdrawalRecord => ({
  id: r.id,
  organizationId: r.organizationId,
  personUserId: r.personUserId,
  amountMinor: r.amountMinor,
  currency: r.currency,
  occurredOn: r.occurredOn,
  note: r.note,
  noteFrom: r.noteFrom as WithdrawalWrittenOn | null,
  version: r.version,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

const NEWEST_FIRST: Prisma.OwnWithdrawalOrderByWithRelationInput[] = [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }];
const within = ({ from, to }: WithdrawalRange): Prisma.OwnWithdrawalWhereInput => (from === undefined && to === undefined ? {} : { occurredOn: { ...(from !== undefined ? { gte: from } : {}), ...(to !== undefined ? { lte: to } : {}) } });

/** MUT-2531: `lockOpen` refuses a write dated in a month the business closed. Called first in its transaction (prisma.ts `lockOpenPeriod`). */
export type LockOpenPeriod = (tx: Prisma.TransactionClient, organizationId: string, dates: ReadonlyArray<string | undefined>) => Promise<void>;

export function prismaOwnWithdrawals(prisma: () => PrismaClient, lockOpen: LockOpenPeriod): OwnWithdrawalRepository {
  const list = async (side: WithdrawalSide, range: WithdrawalRange) => (await prisma().ownWithdrawal.findMany({ where: { ...side, ...within(range) }, orderBy: NEWEST_FIRST })).map(toOwnWithdrawal);
  const read = async (db: Prisma.TransactionClient, side: WithdrawalSide, id: string) => {
    const row = await db.ownWithdrawal.findFirst({ where: { id, ...side } });
    return row && toOwnWithdrawal(row);
  };
  /** The write matched nothing: the version moved, or there is no such record on this side. */
  const missed = (record: OwnWithdrawalRecord | null) => (record ? { kind: 'stale' as const, record } : { kind: 'not_found' as const });
  return {
    listByBusiness: (organizationId, range) => list({ organizationId }, range),
    listByPerson: (personUserId, range) => list({ personUserId }, range),
    getById: (side, id) => read(prisma(), side, id),
    create: (input, at) =>
      prisma().$transaction(async (tx) => {
        await lockOpen(tx, input.organizationId, [input.occurredOn]);
        return toOwnWithdrawal(await tx.ownWithdrawal.create({ data: { ...input, createdAt: at, updatedAt: at } }));
      }),
    update: (side, id, expectedVersion, patch, at) =>
      prisma().$transaction(async (tx) => {
        const before = await read(tx, side, id);
        if (before?.version !== expectedVersion) return missed(before);
        await lockOpen(tx, before.organizationId, [before.occurredOn, patch.occurredOn]);
        // The version again, in the statement itself: another write may have come between.
        const { count } = await tx.ownWithdrawal.updateMany({ where: { id, ...side, version: expectedVersion }, data: { ...patch, version: { increment: 1 }, updatedAt: at } });
        const after = await read(tx, side, id);
        return count > 0 && after ? { kind: 'updated', record: after } : missed(after);
      }),
    remove: (side, id, expectedVersion) =>
      prisma().$transaction(async (tx) => {
        const before = await read(tx, side, id);
        if (before?.version !== expectedVersion) return missed(before);
        await lockOpen(tx, before.organizationId, [before.occurredOn]);
        // One row, given back by the delete: the books read which (prisma-gl-posting.ts). Gone meanwhile, or changed: P2025.
        try {
          await tx.ownWithdrawal.delete({ where: { id, version: expectedVersion } });
        } catch (err) {
          if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025')) throw err;
          return missed(await read(tx, side, id));
        }
        return { kind: 'removed' };
      }),
  };
}
