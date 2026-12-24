import type { OwnWithdrawal, Prisma, PrismaClient } from '@prisma/client';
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

export function prismaOwnWithdrawals(prisma: () => PrismaClient): OwnWithdrawalRepository {
  const list = async (side: WithdrawalSide, range: WithdrawalRange) => (await prisma().ownWithdrawal.findMany({ where: { ...side, ...within(range) }, orderBy: NEWEST_FIRST })).map(toOwnWithdrawal);
  /** The write matched nothing: the version moved, or there is no such record on this side. */
  const missed = async (side: WithdrawalSide, id: string) => {
    const row = await prisma().ownWithdrawal.findFirst({ where: { id, ...side } });
    return row ? { kind: 'stale' as const, record: toOwnWithdrawal(row) } : { kind: 'not_found' as const };
  };
  return {
    listByBusiness: (organizationId, range) => list({ organizationId }, range),
    listByPerson: (personUserId, range) => list({ personUserId }, range),
    async getById(side, id) {
      const row = await prisma().ownWithdrawal.findFirst({ where: { id, ...side } });
      return row && toOwnWithdrawal(row);
    },
    async create(input, at) {
      return toOwnWithdrawal(await prisma().ownWithdrawal.create({ data: { ...input, createdAt: at, updatedAt: at } }));
    },
    async update(side, id, expectedVersion, patch, at) {
      const [row] = await prisma().ownWithdrawal.updateManyAndReturn({ where: { id, ...side, version: expectedVersion }, data: { ...patch, version: { increment: 1 }, updatedAt: at } });
      return row ? { kind: 'updated', record: toOwnWithdrawal(row) } : missed(side, id);
    },
    async remove(side, id, expectedVersion) {
      const { count } = await prisma().ownWithdrawal.deleteMany({ where: { id, ...side, version: expectedVersion } });
      return count > 0 ? { kind: 'removed' } : missed(side, id);
    },
  };
}
