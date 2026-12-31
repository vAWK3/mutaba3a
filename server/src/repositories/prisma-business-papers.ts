import type { Attachment, BusinessPaper, BusinessPaperLink, BusinessPaperType, Prisma, PrismaClient } from '@prisma/client';
import { copyChange } from '../business-papers/custom-types.js';
import { UniqueViolation } from './memory.js';
import { papersChanged, papersGone } from './prisma-paper-copies.js';
import type { AttachmentRecord, BusinessPaperLinkRecord, BusinessPaperRecord, BusinessPaperRepository, BusinessPaperTypeRecord } from './ports.js';

const PAPER_FILE = 'BUSINESS_PAPER' as const;
const LIVE = { replacedAt: null, deletedAt: null } as const;

export function toPaper(row: BusinessPaper): BusinessPaperRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    kind: row.kind,
    attachmentId: row.attachmentId,
    issuedOn: row.issuedOn,
    expiresOn: row.expiresOn,
    replacedAt: row.replacedAt,
    deletedAt: row.deletedAt,
    reminderThreshold: row.reminderThreshold,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toLink(row: BusinessPaperLink): BusinessPaperLinkRecord {
  return { id: row.id, organizationId: row.organizationId, paperId: row.paperId, kind: row.kind, tokenDigest: row.tokenDigest, expiresAt: row.expiresAt, revokedAt: row.revokedAt, openCount: row.openCount, lastOpenedAt: row.lastOpenedAt, createdByUserId: row.createdByUserId, createdAt: row.createdAt };
}

function toType(row: BusinessPaperType): BusinessPaperTypeRecord {
  return { id: row.id, organizationId: row.organizationId, kind: row.kind, askingOrganizationId: row.askingOrganizationId, libraryTypeId: row.libraryTypeId, name: row.name, removedAt: row.removedAt, createdByUserId: row.createdByUserId, createdAt: row.createdAt };
}

const toFile = (row: Attachment): AttachmentRecord => row as unknown as AttachmentRecord;

const isUnique = (err: unknown) => typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';

/** MUT-2398: the office's one lock: takes its row and moves `applied` on to `ticket`; false when a newer reading was applied. */
async function moveOn(tx: Prisma.TransactionClient, askingOrganizationId: string, ticket: number): Promise<boolean> {
  return (await tx.documentTypeReading.updateMany({ where: { askingOrganizationId, applied: { lte: ticket } }, data: { applied: ticket } })).count === 1;
}

/** MUT-2496: a custom type has another name: so do its papers' copies. */
async function renamed(tx: Prisma.TransactionClient, type: { organizationId: string; kind: string }, at: Date): Promise<void> {
  const papers = await tx.businessPaper.findMany({ where: { organizationId: type.organizationId, kind: type.kind }, select: { id: true } });
  await papersChanged(tx, papers.map((p) => p.id), at);
}

/**
 * MUT-2012 (ADR-656): business papers on Postgres. One current paper per kind is the partial unique index; a put
 * replaces in one transaction under it, so two racing puts leave one current paper (the loser retries as a replace).
 */
export function prismaBusinessPapers(db: () => PrismaClient): BusinessPaperRepository {
  const currentOf = (tx: Prisma.TransactionClient, organizationId: string, kind: string) => tx.businessPaper.findFirst({ where: { organizationId, kind, ...LIVE } });
  return {
    types: async (organizationId) => (await db().businessPaperType.findMany({ where: { organizationId }, orderBy: [{ createdAt: 'asc' }, { kind: 'asc' }] })).map(toType),
    saveType: async (input, max, ticket) =>
      db().$transaction(async (tx) => {
        if (ticket !== undefined && !(await moveOn(tx, input.askingOrganizationId, ticket))) return { kind: 'stale' as const };
        // The profile's row lock serialises the cap and two adds of one type.
        await tx.$queryRaw`SELECT 1 FROM "organizations" WHERE "id" = ${input.organizationId}::uuid FOR UPDATE`;
        const where = { organizationId_kind: { organizationId: input.organizationId, kind: input.kind } };
        if (await tx.businessPaperType.findUnique({ where })) {
          return { kind: 'saved' as const, type: toType(await tx.businessPaperType.update({ where, data: { name: input.name, removedAt: input.removedAt } })), added: false };
        }
        if ((await tx.businessPaperType.count({ where: { organizationId: input.organizationId, removedAt: null } })) >= max) return { kind: 'cap' as const };
        return { kind: 'saved' as const, type: toType(await tx.businessPaperType.create({ data: input })), added: true };
      }),
    openTypesReading: async (askingOrganizationId) => {
      const row = await db().documentTypeReading.upsert({ where: { askingOrganizationId }, create: { askingOrganizationId, ticket: 1 }, update: { ticket: { increment: 1 } } });
      return row.ticket;
    },
    applyTypesReading: async ({ askingOrganizationId, ticket, types, at }) =>
      db().$transaction(async (tx) => {
        if (!(await moveOn(tx, askingOrganizationId, ticket))) return false;
        const listed = new Map(types.map((t) => [t.id, t]));
        const copies = await tx.businessPaperType.findMany({ where: { askingOrganizationId } });
        for (const copy of copies) {
          const change = copyChange(toType(copy), listed.get(copy.libraryTypeId) ?? null, at);
          if (change) await tx.businessPaperType.update({ where: { id: copy.id }, data: change });
          if (change && change.name !== copy.name) await renamed(tx, copy, at);
        }
        return true;
      }),
    startFile: async (input) =>
      toFile(
        await db().attachment.create({
          data: { id: input.id, organizationId: input.organizationId, kind: PAPER_FILE, filename: input.filename, mimeType: input.mimeType, sizeBytes: input.sizeBytes, storageKey: input.storageKey, status: 'PENDING_UPLOAD', requestId: input.requestId, createdAt: input.at },
        }),
      ),
    getFile: async (organizationId, fileId) => {
      const row = await db().attachment.findFirst({ where: { id: fileId, organizationId, kind: PAPER_FILE, deletedAt: null } });
      return row ? toFile(row) : null;
    },
    completeFile: async (organizationId, fileId, at, generation) => {
      await db().attachment.updateMany({ where: { id: fileId, organizationId, kind: PAPER_FILE, deletedAt: null, status: 'PENDING_UPLOAD' }, data: { status: 'READY', completedAt: at, objectGeneration: generation } });
      const row = await db().attachment.findFirst({ where: { id: fileId, organizationId, kind: PAPER_FILE, deletedAt: null } });
      return row ? toFile(row) : null;
    },
    current: async (organizationId) => (await db().businessPaper.findMany({ where: { organizationId, ...LIVE } })).map(toPaper),
    getById: async (organizationId, id) => {
      const row = await db().businessPaper.findFirst({ where: { id, organizationId, ...LIVE } });
      return row ? toPaper(row) : null;
    },
    versionOf: async (organizationId, paperId) => {
      const row = await db().businessPaper.findFirst({ where: { id: paperId, organizationId } });
      return row ? toPaper(row) : null;
    },
    fileOf: async (organizationId, attachmentId) => {
      const row = await db().attachment.findFirst({ where: { id: attachmentId, organizationId, kind: PAPER_FILE, deletedAt: null } });
      return row ? toFile(row) : null;
    },
    history: async (organizationId, kind) => {
      const rows = await db().businessPaper.findMany({ where: { organizationId, kind, OR: [{ replacedAt: { not: null } }, { deletedAt: { not: null } }] } });
      const at = (p: BusinessPaper) => (p.replacedAt ?? p.deletedAt ?? p.createdAt).getTime();
      return rows.sort((a, b) => at(b) - at(a)).map(toPaper);
    },
    put: async (input) => {
      try {
        return await db().$transaction(async (tx) => {
          const file = await tx.attachment.findFirst({ where: { id: input.attachmentId, organizationId: input.organizationId, kind: PAPER_FILE, deletedAt: null, status: 'READY' } });
          if (!file || (await tx.businessPaper.count({ where: { attachmentId: input.attachmentId } })) > 0) return { kind: 'file_not_found' as const };
          const before = await tx.businessPaper.updateManyAndReturn({ where: { organizationId: input.organizationId, kind: input.kind, ...LIVE }, data: { replacedAt: input.at, updatedAt: input.at }, select: { id: true } });
          const row = await tx.businessPaper.create({
            data: { id: input.id, organizationId: input.organizationId, kind: input.kind, attachmentId: input.attachmentId, issuedOn: input.issuedOn, expiresOn: input.expiresOn, createdByUserId: input.userId, createdAt: input.at, updatedAt: input.at },
          });
          await papersChanged(tx, [...before.map((p) => p.id), row.id], input.at);
          return { kind: 'put' as const, paper: toPaper(row), replaced: before.length > 0 };
        });
      } catch (err) {
        if (isUnique(err)) throw new UniqueViolation('business_papers_one_current_key');
        throw err;
      }
    },
    patch: async (input) =>
      db().$transaction(async (tx) => {
        const row = await currentOf(tx, input.organizationId, input.kind);
        if (!row) return null;
        const expiryChanged = input.expiresOn !== undefined && input.expiresOn !== row.expiresOn;
        const updated = await tx.businessPaper.update({
          where: { id: row.id },
          data: { ...(input.issuedOn !== undefined ? { issuedOn: input.issuedOn } : {}), ...(expiryChanged ? { expiresOn: input.expiresOn, reminderThreshold: null } : {}), updatedAt: input.at },
        });
        await papersChanged(tx, [row.id], input.at);
        return toPaper(updated);
      }),
    remove: async (input) =>
      db().$transaction(async (tx) => {
        const row = await currentOf(tx, input.organizationId, input.kind);
        if (!row) return null;
        const { count } = await tx.businessPaper.updateMany({ where: { id: row.id, ...LIVE }, data: { deletedAt: input.at, updatedAt: input.at } });
        if (count === 0) return null;
        await papersChanged(tx, [row.id], input.at);
        return toPaper({ ...row, deletedAt: input.at, updatedAt: input.at });
      }),
    restore: async (input) => {
      try {
        return await db().$transaction(async (tx) => {
          if (await currentOf(tx, input.organizationId, input.kind)) return { kind: 'conflict' as const };
          const removed = await tx.businessPaper.findFirst({ where: { organizationId: input.organizationId, kind: input.kind, replacedAt: null, deletedAt: { gte: input.since } }, orderBy: { deletedAt: 'desc' } });
          if (!removed) return { kind: 'gone' as const };
          const row = await tx.businessPaper.update({ where: { id: removed.id }, data: { deletedAt: null, updatedAt: input.at } });
          await papersChanged(tx, [row.id], input.at);
          return { kind: 'restored' as const, paper: toPaper(row) };
        });
      } catch (err) {
        if (isUnique(err)) return { kind: 'conflict' };
        throw err;
      }
    },
    expiringBy: async (expiresBy) => (await db().businessPaper.findMany({ where: { ...LIVE, expiresOn: { not: null, lte: expiresBy } } })).map(toPaper),
    markReminded: async (input) => {
      const { count } = await db().businessPaper.updateMany({ where: { id: input.id, ...LIVE, expiresOn: input.expiresOn, OR: [{ reminderThreshold: null }, { reminderThreshold: { gt: input.threshold } }] }, data: { reminderThreshold: input.threshold } });
      return count === 1;
    },
    purgeOld: async (before, at) => {
      const old = await db().businessPaper.findMany({ where: { OR: [{ replacedAt: { lt: before } }, { replacedAt: null, deletedAt: { lt: before } }] } });
      if (old.length === 0) return [];
      const ids = old.map((p) => p.id);
      const files = await db().attachment.findMany({ where: { id: { in: old.map((p) => p.attachmentId) }, kind: PAPER_FILE, deletedAt: null } });
      await db().$transaction(async (tx) => {
        await tx.businessPaperLink.deleteMany({ where: { paperId: { in: ids } } });
        await tx.businessPaper.deleteMany({ where: { id: { in: ids } } });
        await tx.attachment.updateMany({ where: { id: { in: files.map((f) => f.id) } }, data: { deletedAt: at } });
        await papersGone(tx, ids, at);
      });
      return files.map((f) => f.storageKey);
    },
    createLink: async (input, max) =>
      db().$transaction(async (tx) => {
        // The profile's row lock serialises the cap.
        await tx.$queryRaw`SELECT 1 FROM "organizations" WHERE "id" = ${input.organizationId}::uuid FOR UPDATE`;
        const liveCount = await tx.businessPaperLink.count({ where: { organizationId: input.organizationId, revokedAt: null, expiresAt: { gt: input.at } } });
        if (liveCount >= max) return { kind: 'cap' as const };
        const row = await tx.businessPaperLink.create({
          data: { id: input.id, organizationId: input.organizationId, paperId: input.paperId, kind: input.kind, tokenDigest: input.tokenDigest, expiresAt: input.expiresAt, createdByUserId: input.createdByUserId, createdAt: input.at },
        });
        return { kind: 'created' as const, link: toLink(row) };
      }),
    liveLinks: async (organizationId, at) => (await db().businessPaperLink.findMany({ where: { organizationId, revokedAt: null, expiresAt: { gt: at } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })).map(toLink),
    revokeLink: async (input) => {
      const { count } = await db().businessPaperLink.updateMany({ where: { id: input.id, organizationId: input.organizationId, revokedAt: null }, data: { revokedAt: input.at } });
      if (count === 0) return null;
      const row = await db().businessPaperLink.findUnique({ where: { id: input.id } });
      return row ? toLink(row) : null;
    },
    findLinkByDigest: async (tokenDigest) => {
      const row = await db().businessPaperLink.findUnique({ where: { tokenDigest } });
      return row ? toLink(row) : null;
    },
    recordLinkOpen: async (input) => {
      await db().businessPaperLink.updateMany({ where: { id: input.id }, data: { openCount: { increment: 1 }, lastOpenedAt: input.at } });
    },
  };
}
