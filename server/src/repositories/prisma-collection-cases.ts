import type { Attachment, CaseEvidence, CollectionCase, PrismaClient } from '@prisma/client';
import type { CaseEvidenceKind, CaseEvidenceRecord, CaseEvidenceRepository, CollectionCaseRecord, CollectionCaseRepository } from '../collections/records.js';
import type { AttachmentRecord } from './ports.js';

const EVIDENCE_FILE = 'CASE_EVIDENCE' as const;
const toFile = (row: Attachment): AttachmentRecord => row as unknown as AttachmentRecord;
const toCase = (row: CollectionCase): CollectionCaseRecord => ({ ...row });
const toEvidence = (row: CaseEvidence): CaseEvidenceRecord => ({ ...row, kind: row.kind as CaseEvidenceKind });

/** MUT-2323 (epic MUT-2321): collection files' decisions on Postgres, one row per customer and currency (unique). */
export function prismaCollectionCases(db: () => PrismaClient): CollectionCaseRepository {
  return {
    get: async (organizationId, customerId, currency) => {
      const row = await db().collectionCase.findUnique({ where: { organizationId_customerId_currency: { organizationId, customerId, currency } } });
      return row ? toCase(row) : null;
    },
    listOf: async (organizationId) => (await db().collectionCase.findMany({ where: { organizationId } })).map(toCase),
    set: async ({ organizationId, customerId, currency, patch, at }) => {
      const data = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      const row = await db().collectionCase.upsert({
        where: { organizationId_customerId_currency: { organizationId, customerId, currency } },
        create: { organizationId, customerId, currency, ...data, createdAt: at, updatedAt: at },
        update: { ...data, updatedAt: at },
      });
      return toCase(row);
    },
  };
}

/** MUT-2323: evidence rows and their CASE_EVIDENCE files on Postgres; a row and its file are written together. */
export function prismaCaseEvidence(db: () => PrismaClient): CaseEvidenceRepository {
  const withFile = async (e: CaseEvidence | null) => {
    if (!e) return null;
    const file = await db().attachment.findFirst({ where: { id: e.attachmentId, organizationId: e.organizationId, kind: EVIDENCE_FILE } });
    return file ? { evidence: toEvidence(e), file: toFile(file) } : null;
  };
  return {
    start: async (input) =>
      db().$transaction(async (tx) => {
        const file = await tx.attachment.create({ data: { id: input.attachmentId, organizationId: input.organizationId, kind: EVIDENCE_FILE, filename: input.filename, mimeType: input.mimeType, sizeBytes: input.sizeBytes, storageKey: input.storageKey, status: 'PENDING_UPLOAD', requestId: input.requestId, createdAt: input.at } });
        const evidence = await tx.caseEvidence.create({ data: { id: input.id, organizationId: input.organizationId, customerId: input.customerId, currency: input.currency, kind: input.kind, attachmentId: file.id, createdAt: input.at, createdByUserId: input.userId } });
        return { evidence: toEvidence(evidence), file: toFile(file) };
      }),
    get: async (organizationId, id) => withFile(await db().caseEvidence.findFirst({ where: { id, organizationId, deletedAt: null } })),
    completeFile: async (organizationId, id, at, generation) => {
      const e = await db().caseEvidence.findFirst({ where: { id, organizationId, deletedAt: null } });
      if (!e) return null;
      await db().attachment.updateMany({ where: { id: e.attachmentId, organizationId, kind: EVIDENCE_FILE, deletedAt: null, status: 'PENDING_UPLOAD' }, data: { status: 'READY', completedAt: at, objectGeneration: generation } });
      const row = await db().attachment.findFirst({ where: { id: e.attachmentId, organizationId, kind: EVIDENCE_FILE, deletedAt: null } });
      return row ? toFile(row) : null;
    },
    listOf: async (organizationId, customerId, currency) => {
      const rows = await db().caseEvidence.findMany({ where: { organizationId, customerId, deletedAt: null, OR: [{ currency: null }, { currency }] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      if (rows.length === 0) return [];
      const files = new Map((await db().attachment.findMany({ where: { organizationId, kind: EVIDENCE_FILE, id: { in: rows.map((r) => r.attachmentId) } } })).map((f) => [f.id, f]));
      return rows.flatMap((r) => {
        const f = files.get(r.attachmentId);
        return f ? [{ evidence: toEvidence(r), file: toFile(f) }] : [];
      });
    },
    remove: async ({ organizationId, id, at }) =>
      db().$transaction(async (tx) => {
        const e = await tx.caseEvidence.findFirst({ where: { id, organizationId, deletedAt: null } });
        if (!e) return null;
        const row = await tx.caseEvidence.update({ where: { id }, data: { deletedAt: at } });
        await tx.attachment.updateMany({ where: { id: e.attachmentId, organizationId, kind: EVIDENCE_FILE, deletedAt: null }, data: { deletedAt: at } });
        return toEvidence(row);
      }),
    purgeOld: async (before) =>
      db().$transaction(async (tx) => {
        const rows = await tx.caseEvidence.findMany({ where: { deletedAt: { lt: before } }, take: 500 });
        if (rows.length === 0) return [];
        const files = await tx.attachment.findMany({ where: { kind: EVIDENCE_FILE, id: { in: rows.map((r) => r.attachmentId) } }, select: { id: true, storageKey: true } });
        await tx.caseEvidence.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
        await tx.attachment.deleteMany({ where: { kind: EVIDENCE_FILE, id: { in: files.map((f) => f.id) } } });
        return files.map((f) => f.storageKey);
      }),
  };
}
