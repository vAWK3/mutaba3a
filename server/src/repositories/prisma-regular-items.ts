import { Prisma, type PrismaClient, type RegularItem } from '@prisma/client';
import type { RegularKind } from '../regular-items/rules.js';
import type { RegularItemRecord, RegularItemRepository } from './ports.js';

/** MUT-2462 (ADR-777): regular items on Postgres. */
const toItem = (r: RegularItem): RegularItemRecord => ({ ...r, kind: r.kind as RegularKind });

export function prismaRegularItems(prisma: () => PrismaClient): RegularItemRepository {
  const getById = async (organizationId: string, id: string) => {
    const row = await prisma().regularItem.findFirst({ where: { id, organizationId } });
    return row && toItem(row);
  };
  /** Why a write at a version changed nothing. */
  const missed = async (organizationId: string, id: string) => {
    const record = await getById(organizationId, id);
    return record ? { kind: 'stale' as const, record } : { kind: 'not_found' as const };
  };
  return {
    getById,
    async list(organizationId) {
      return (await prisma().regularItem.findMany({ where: { organizationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toItem);
    },
    async create(organizationId, item, at) {
      try {
        return { kind: 'created', record: toItem(await prisma().regularItem.create({ data: { ...item, organizationId, createdAt: at, updatedAt: at } })) };
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002' || item.suggestionKey === null) throw err;
        return { kind: 'taken', record: toItem(await prisma().regularItem.findUniqueOrThrow({ where: { organizationId_suggestionKey: { organizationId, suggestionKey: item.suggestionKey } } })) };
      }
    },
    async update(organizationId, id, expectedVersion, patch, at) {
      const [row] = await prisma().regularItem.updateManyAndReturn({ where: { id, organizationId, version: expectedVersion }, data: { ...patch, version: { increment: 1 }, updatedAt: at } });
      return row ? { kind: 'updated', record: toItem(row) } : missed(organizationId, id);
    },
    async remove(organizationId, id, expectedVersion, at) {
      const removed = await prisma().$transaction(async (tx) => {
        const item = await tx.regularItem.findFirst({ where: { id, organizationId, version: expectedVersion } });
        if (!item || (await tx.regularItem.deleteMany({ where: { id, version: expectedVersion } })).count === 0) return false;
        if (item.suggestionKey !== null) await tx.regularDismissal.createMany({ data: [{ organizationId, key: item.suggestionKey, createdAt: at }], skipDuplicates: true });
        return true;
      });
      return removed ? { kind: 'removed' } : missed(organizationId, id);
    },
    async dismissed(organizationId) {
      return (await prisma().regularDismissal.findMany({ where: { organizationId }, select: { key: true }, orderBy: { key: 'asc' } })).map((d) => d.key);
    },
    async setDismissed(organizationId, key, dismissed, at) {
      if (dismissed) await prisma().regularDismissal.createMany({ data: [{ organizationId, key, createdAt: at }], skipDuplicates: true });
      else await prisma().regularDismissal.deleteMany({ where: { organizationId, key } });
    },
  };
}
