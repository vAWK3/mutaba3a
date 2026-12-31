import type { Prisma, PrismaClient } from '@prisma/client';
import { copyCounts, erasureDue, stateOf, type CopyTask, type MakhzanErasure, type PaperCopyRepository } from '../business-papers/copies.js';
import type { AuditEventInput } from './ports.js';

type Tx = Prisma.TransactionClient;

/**
 * MUT-2496 (ADR-822): in the transaction that changes these papers: owed a revision up, where the business is on or the
 * paper was owed before (so a change made while it is off is still counted). In id order, as every caller, so that two
 * changes at once can't wait for each other.
 */
export async function papersChanged(tx: Tx, paperIds: readonly string[], at: Date): Promise<void> {
  if (paperIds.length === 0) return;
  await tx.$executeRaw`
    INSERT INTO "makhzan_paper_copies" AS c ("paperId", "organizationId", "revision", "nextTryAt")
    SELECT p."id", p."organizationId", 1, ${at} FROM "business_papers" p
    WHERE p."id" = ANY(${[...paperIds]}::uuid[])
      AND (EXISTS (SELECT 1 FROM "makhzan_paper_switches" s WHERE s."organizationId" = p."organizationId") OR EXISTS (SELECT 1 FROM "makhzan_paper_copies" o WHERE o."paperId" = p."id"))
    ORDER BY p."id"
    ON CONFLICT ("paperId") DO UPDATE SET "revision" = c."revision" + 1, "tries" = 0, "nextTryAt" = ${at}`;
}

/** In the transaction that deletes these papers for good: their rows stay until Makhzan confirms. */
export async function papersGone(tx: Tx, paperIds: readonly string[], at: Date): Promise<void> {
  await tx.makhzanPaperCopy.updateMany({ where: { paperId: { in: [...paperIds] } }, data: { erase: true, tries: 0, nextTryAt: at, errorCode: null } });
}

/** In the account purge, before the rows go: what these businesses had at Makhzan, and the requests they asked for there. A personal profile has no papers. */
export async function oweErasures(tx: Tx, organizationIds: readonly string[], at: Date): Promise<void> {
  const requests = await tx.documentRequest.findMany({ where: { askingOrganizationId: { in: [...organizationIds] }, makhzanId: { not: null } }, select: { askingOrganizationId: true, makhzanId: true } });
  const businesses = await tx.organization.findMany({ where: { id: { in: [...organizationIds] }, profileType: 'BUSINESS' }, select: { id: true } });
  await tx.makhzanErasure.createMany({
    data: [
      ...businesses.map(({ id }) => ({ id, organizationId: id, makhzanRequestId: null, queuedAt: at, nextTryAt: erasureDue(at) })),
      ...requests.map((r) => ({ id: r.makhzanId!, organizationId: r.askingOrganizationId, makhzanRequestId: r.makhzanId, queuedAt: at, nextTryAt: erasureDue(at) })),
    ],
    skipDuplicates: true,
  });
}

/** MUT-2496: what is owed to Makhzan of the business papers, on Postgres. */
export function prismaPaperCopies(db: () => PrismaClient, auditRows: (rows: AuditEventInput[], at: Date) => Prisma.AuditEventCreateManyInput[]): PaperCopyRepository {
  return {
    switchOf: async (organizationId) => (await db().makhzanPaperSwitch.findUnique({ where: { organizationId } }))?.onSince ?? null,
    setSwitch: async ({ organizationId, enabled, at, audit }) =>
      db().$transaction(async (tx) => {
        if ((await tx.organization.count({ where: { id: organizationId } })) === 0) return false;
        if (enabled) await tx.makhzanPaperSwitch.createMany({ data: [{ organizationId, onSince: at }], skipDuplicates: true });
        else await tx.makhzanPaperSwitch.deleteMany({ where: { organizationId } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        return true;
      }),
    claimCopy: async (at, leaseMs) => {
      const [row] = await db().$queryRaw<CopyTask[]>`
        UPDATE "makhzan_paper_copies" SET "tries" = "tries" + 1, "nextTryAt" = ${new Date(at.getTime() + leaseMs)}
        WHERE "paperId" = (
          SELECT c."paperId" FROM "makhzan_paper_copies" c
          WHERE c."nextTryAt" <= ${at} AND (c."erase" OR EXISTS (SELECT 1 FROM "makhzan_paper_switches" s WHERE s."organizationId" = c."organizationId"))
          ORDER BY c."nextTryAt", c."paperId" LIMIT 1 FOR UPDATE OF c SKIP LOCKED)
        RETURNING "paperId"::text AS "paperId", "organizationId"::text AS "organizationId", "revision", "tries", "erase"`;
      return row ?? null;
    },
    // One statement, so the revision is the one of exactly these details.
    toCopy: async (paperId) => {
      const [row] = await db().$queryRaw<
        Array<{ organizationId: string; revision: number; sha256: string | null; errorCode: string | null; kind: string; name: string | null; issuedOn: string | null; expiresOn: string | null; replacedAt: Date | null; deletedAt: Date | null; storageKey: string | null; generation: string | null; scanStatus: string | null }>
      >`
        SELECT p."organizationId"::text AS "organizationId", c."revision", c."sha256", c."errorCode", p."kind", k."name", p."issuedOn", p."expiresOn", p."replacedAt", p."deletedAt",
          a."storageKey", a."objectGeneration" AS "generation", a."scanStatus"::text AS "scanStatus"
        FROM "makhzan_paper_copies" c
        JOIN "business_papers" p ON p."id" = c."paperId"
        LEFT JOIN "business_paper_kinds" k ON k."organizationId" = p."organizationId" AND k."kind" = p."kind"
        LEFT JOIN "attachments" a ON a."id" = p."attachmentId" AND a."deletedAt" IS NULL
        WHERE c."paperId" = ${paperId}::uuid AND NOT c."erase"`;
      if (!row) return null;
      const { replacedAt, deletedAt, storageKey, generation, scanStatus, ...rest } = row;
      return { ...rest, paperId, state: stateOf({ replacedAt, deletedAt }), file: storageKey === null ? null : { storageKey, generation, scanStatus: scanStatus! } };
    },
    settleCopy: async ({ paperId, revision, tries, erase, at, result }) => {
      const copies = db().makhzanPaperCopy;
      if (result === 'erased') return void (await copies.deleteMany({ where: { paperId, erase: true } }));
      if ('arrived' in result) {
        await db().$executeRaw`
          UPDATE "makhzan_paper_copies" SET "arrivedRevision" = ${revision}, "sha256" = ${result.arrived},
            "nextTryAt" = CASE WHEN "revision" = ${revision} THEN NULL ELSE "nextTryAt" END, "errorCode" = CASE WHEN "revision" = ${revision} THEN NULL ELSE "errorCode" END
          WHERE "paperId" = ${paperId}::uuid AND NOT "erase" AND ("arrivedRevision" IS NULL OR "arrivedRevision" < ${revision})`;
        return;
      }
      const data = 'revise' in result ? { revision: result.revise, tries: 0, nextTryAt: at } : 'stopped' in result ? { nextTryAt: null, errorCode: result.stopped } : { nextTryAt: result.retryAt, errorCode: result.code, ...(result.sha256 ? { sha256: result.sha256 } : {}) };
      await copies.updateMany({ where: { paperId, revision, tries, erase }, data });
    },
    overview: async () => {
      const [rows, on] = await Promise.all([
        db().makhzanPaperCopy.findMany({ select: { organizationId: true, erase: true, revision: true, arrivedRevision: true, errorCode: true } }),
        db().makhzanPaperSwitch.findMany({ select: { organizationId: true } }),
      ]);
      return copyCounts(rows, new Set(on.map((s) => s.organizationId)));
    },
    papersOf: async (organizationId) => {
      const [papers, rows] = await Promise.all([db().businessPaper.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }), db().makhzanPaperCopy.findMany({ where: { organizationId } })]);
      const known = new Map(rows.map((r) => [r.paperId, r]));
      return papers.map((p) => {
        const row = known.get(p.id);
        return { paperId: p.id, kind: p.kind, issuedOn: p.issuedOn, expiresOn: p.expiresOn, state: stateOf(p), revision: row?.revision ?? null, arrivedRevision: row?.arrivedRevision ?? null, sha256: row?.sha256 ?? null, errorCode: row?.errorCode ?? null };
      });
    },
    queue: async (organizationId, at) =>
      db().$executeRaw`
        INSERT INTO "makhzan_paper_copies" ("paperId", "organizationId", "revision", "nextTryAt")
        SELECT p."id", p."organizationId", 1, ${at} FROM "business_papers" p WHERE p."organizationId" = ${organizationId}::uuid ORDER BY p."id"
        ON CONFLICT ("paperId") DO NOTHING`,
    again: async (organizationId, paperIds, at) =>
      (await db().makhzanPaperCopy.updateMany({ where: { organizationId, erase: false, paperId: { in: [...paperIds] } }, data: { revision: { increment: 1 }, arrivedRevision: null, sha256: null, errorCode: null, tries: 0, nextTryAt: at } })).count,
    claimErasure: async (at, leaseMs) => {
      const [row] = await db().$queryRaw<MakhzanErasure[]>`
        UPDATE "makhzan_erasures" SET "tries" = "tries" + 1, "nextTryAt" = ${new Date(at.getTime() + leaseMs)}
        WHERE "id" = (SELECT "id" FROM "makhzan_erasures" WHERE "nextTryAt" <= ${at} ORDER BY "nextTryAt", "id" LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING "id"::text AS "id", "organizationId"::text AS "organizationId", "makhzanRequestId"::text AS "makhzanRequestId", "tries"`;
      return row ?? null;
    },
    settleErasure: async ({ id, tries, result }) => {
      if (result === 'done') await db().makhzanErasure.deleteMany({ where: { id } });
      else await db().makhzanErasure.updateMany({ where: { id, tries }, data: { nextTryAt: result.retryAt, errorCode: result.code } });
    },
    erasuresWaiting: async () => {
      const rows = await db().makhzanErasure.groupBy({ by: ['errorCode'], _count: { _all: true } });
      return { waiting: rows.reduce((n, r) => n + r._count._all, 0), codes: Object.fromEntries(rows.flatMap((r) => (r.errorCode ? [[r.errorCode, r._count._all]] : []))) };
    },
  };
}
