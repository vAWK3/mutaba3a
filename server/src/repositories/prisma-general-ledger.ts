import type { Prisma, PrismaClient } from '@prisma/client';
import type { ChartChange, ChartSnapshot, GeneralLedgerRepository } from '../general-ledger/records.js';
import { lockOrganization } from './prisma.js';

/** MUT-1280: the chart on Postgres. `change` holds the organization's row, so it never interleaves with another one or with a profile edit. */
export function prismaGeneralLedger(client: () => PrismaClient): GeneralLedgerRepository {
  async function read(db: Prisma.TransactionClient | PrismaClient, organizationId: string): Promise<ChartSnapshot> {
    const [organization, books, accounts, mappings] = await Promise.all([
      db.organization.findUnique({ where: { id: organizationId }, select: { defaultCurrency: true } }),
      db.glBooks.findUnique({ where: { organizationId } }),
      db.glAccount.findMany({ where: { organizationId }, orderBy: { code: 'asc' } }),
      db.glMapping.findMany({ where: { organizationId }, orderBy: [{ kind: 'asc' }, { key: 'asc' }] }),
    ]);
    // usedAccountIds: MUT-1281 adds gl_lines (with a RESTRICT foreign key to the account) and fills it.
    return { defaultCurrency: organization?.defaultCurrency ?? null, books, accounts, mappings, usedAccountIds: new Set() };
  }

  async function apply(tx: Prisma.TransactionClient, organizationId: string, change: ChartChange): Promise<void> {
    if (change.openBooks) await tx.glBooks.create({ data: change.openBooks });
    // Mappings first: a deleted account may be named by one (the foreign key is RESTRICT).
    for (const { kind, key } of change.deleteMappings ?? []) await tx.glMapping.deleteMany({ where: { organizationId, kind, key } });
    if (change.deleteAccountIds?.length) await tx.glAccount.deleteMany({ where: { organizationId, id: { in: [...change.deleteAccountIds] } } });
    if (change.openBooks) await tx.glAccount.createMany({ data: [...(change.putAccounts ?? [])] });
    else for (const account of change.putAccounts ?? []) await tx.glAccount.upsert({ where: { id: account.id }, create: account, update: account });
    for (const mapping of change.putMappings ?? []) {
      const { kind, key } = mapping;
      await tx.glMapping.upsert({ where: { organizationId_kind_key: { organizationId, kind, key } }, create: mapping, update: mapping });
    }
  }

  return {
    read: (organizationId) => read(client(), organizationId),
    change: (organizationId, decide) =>
      client().$transaction(async (tx) => {
        await lockOrganization(tx, organizationId);
        const { change, result } = decide(await read(tx, organizationId));
        await apply(tx, organizationId, change);
        return result;
      }),
  };
}
