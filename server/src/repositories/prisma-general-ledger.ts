import type { Prisma, PrismaClient } from '@prisma/client';
import type { ChartChange, ChartSnapshot, GeneralLedgerRepository } from '../general-ledger/records.js';
import { auditLedger } from '../general-ledger/audit.js';
import { syncSources } from '../general-ledger/engine.js';
import type { Posting } from '../general-ledger/journal.js';
import { getGlEntry, glReportLines, heldGlPartnerEvents, listGlEntries, prismaJournalTx, prismaManualTx, prismaPartnerTx, prismaReplayTx } from './prisma-gl-journal.js';
import { lockOrganization } from './prisma.js';

/** MUT-1281: the posting rules and their record reader on one transaction. Null: this server posts nothing (GENERAL_LEDGER off). */
export type PrismaPosting = (tx: Prisma.TransactionClient) => Posting;

/** A batch is seconds; a dry run of a large profile is one long read. */
const REPLAY_TIMEOUT_MS = 10 * 60_000;

/** MUT-1280: the chart on Postgres. `change` holds the organization's row, so it never interleaves with another one or with a profile edit. */
export function prismaGeneralLedger(client: () => PrismaClient, postingOf: () => PrismaPosting | null = () => null): GeneralLedgerRepository {
  async function read(db: Prisma.TransactionClient | PrismaClient, organizationId: string): Promise<ChartSnapshot> {
    const [organization, books, accounts, mappings, used] = await Promise.all([
      db.organization.findUnique({ where: { id: organizationId }, select: { defaultCurrency: true } }),
      db.glBooks.findUnique({ where: { organizationId } }),
      db.glAccount.findMany({ where: { organizationId }, orderBy: { code: 'asc' } }),
      db.glMapping.findMany({ where: { organizationId }, orderBy: [{ kind: 'asc' }, { key: 'asc' }] }),
      db.glAccount.findMany({ where: { organizationId, lines: { some: {} } }, select: { id: true } }),
    ]);
    return { defaultCurrency: organization?.defaultCurrency ?? null, books, accounts, mappings, usedAccountIds: new Set(used.map((a) => a.id)) };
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
    listEntries: (organizationId, filter, page) => listGlEntries(client(), organizationId, filter, page),
    getEntry: (organizationId, id) => getGlEntry(client(), organizationId, id),
    reportLines: (organizationId, filter) => glReportLines(client(), organizationId, filter),
    manual: (_organizationId, work) => client().$transaction((tx) => work(prismaManualTx(tx))),
    partner: (_organizationId, work) => client().$transaction((tx) => work(prismaPartnerTx(tx))),
    replay(_organizationId, work) {
      const posting = postingOf();
      if (!posting) return Promise.reject(new Error('general ledger: this server posts nothing'));
      return client().$transaction((tx) => work(prismaReplayTx(tx, posting(tx))), { timeout: REPLAY_TIMEOUT_MS });
    },
    heldPartnerEvents: (organizationId) => heldGlPartnerEvents(client(), organizationId),
    async audit(organizationId) {
      const posting = postingOf();
      // Reads only, outside a transaction: a long check must not hold a posting up, and a row written meanwhile shows next run.
      return posting ? auditLedger(prismaJournalTx(client()), posting(client()), organizationId) : null;
    },
    async sync(organizationId, refs, options) {
      const posting = postingOf();
      if (!posting) return { posted: [], withoutRate: [] };
      return client().$transaction((tx) => syncSources(prismaJournalTx(tx), posting(tx), organizationId, refs, options));
    },
  };
}
