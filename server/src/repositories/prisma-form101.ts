import type { Form101Attachment as AttachmentRow, Form101Child as ChildRow, Form101Invitation as InvitationRow, Form101Version as VersionRow, Prisma, PrismaClient } from '@prisma/client';
import type { Form101AttachmentRecord, Form101ContactKind, Form101Full, Form101InvitationRecord, Form101Repository, Form101SignatureMethod, Form101VersionRecord, StoredForm101Child, StoredForm101Data } from '../payroll/form101/repository.js';
import type { CarryOverPart, Form101AttachmentKind, Form101Status } from '../payroll/form101/types.js';

/**
 * MUT-1901: Form 101 on Postgres. A draft write and a lock are `updateMany … WHERE status = 'DRAFT'` (a lost race reads
 * as `locked`), and the migration's trigger refuses any change to a locked row's data underneath. The version number is
 * taken in the same transaction as the insert; the unique (employeeId, taxYear, versionNo) settles a race.
 */
type Tx = Prisma.TransactionClient;

export function toForm101Version(row: VersionRow): Form101VersionRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    employeeId: row.employeeId,
    taxYear: row.taxYear,
    versionNo: row.versionNo,
    supersedesId: row.supersedesId,
    status: row.status as Form101Status,
    rulesVersion: row.rulesVersion,
    data: row.data as unknown as StoredForm101Data,
    carriedParts: row.carriedParts as CarryOverPart[],
    confirmedParts: row.confirmedParts as CarryOverPart[],
    declarationText: row.declarationText,
    declarationLocale: row.declarationLocale,
    declarationHash: row.declarationHash,
    employeeConfirmedAt: row.employeeConfirmedAt,
    lockedAt: row.lockedAt,
    employeePdfAttachmentId: row.employeePdfAttachmentId,
    toSignPdfAttachmentId: row.toSignPdfAttachmentId,
    acceptedAt: row.acceptedAt,
    rejectedAt: row.rejectedAt,
    rejectedReason: row.rejectedReason,
    reviewedByUserId: row.reviewedByUserId,
    signedPdfAttachmentId: row.signedPdfAttachmentId,
    signedAt: row.signedAt,
    signatureMethod: row.signatureMethod as Form101SignatureMethod | null,
    signatureValidationAt: row.signatureValidationAt,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const toChild = (row: ChildRow): StoredForm101Child => ({ position: row.position, sealed: row.sealed, inCustody: row.inCustody, childAllowance: row.childAllowance });
const toAttachment = (row: AttachmentRow): Form101AttachmentRecord => ({ id: row.id, organizationId: row.organizationId, versionId: row.versionId, kind: row.kind as Form101AttachmentKind, row: row.row, attachmentId: row.attachmentId, createdAt: row.createdAt });
const toInvitation = (row: InvitationRow): Form101InvitationRecord => ({ ...row, contactKind: row.contactKind as Form101ContactKind });
const json = (data: StoredForm101Data) => data as unknown as Prisma.InputJsonObject;
const NEWEST: Prisma.Form101VersionOrderByWithRelationInput[] = [{ taxYear: 'desc' }, { versionNo: 'desc' }];

async function full(tx: Tx | PrismaClient, row: VersionRow | null): Promise<Form101Full | null> {
  if (!row) return null;
  const children = await tx.form101Child.findMany({ where: { versionId: row.id }, orderBy: { position: 'asc' } });
  return { version: toForm101Version(row), children: children.map(toChild) };
}

async function replaceChildren(tx: Tx, organizationId: string, versionId: string, children: readonly StoredForm101Child[]): Promise<void> {
  await tx.form101Child.deleteMany({ where: { versionId } });
  if (children.length > 0) await tx.form101Child.createMany({ data: children.map((c) => ({ organizationId, versionId, ...c })) });
}

/** The draft-only write: `ok` with the row, or why not (`not_found` / `locked`). */
async function draftWrite(tx: Tx, organizationId: string, versionId: string, data: Prisma.Form101VersionUpdateManyMutationInput): Promise<{ kind: 'ok'; row: VersionRow } | { kind: 'locked' } | { kind: 'not_found' }> {
  const updated = await tx.form101Version.updateMany({ where: { id: versionId, organizationId, status: 'DRAFT' }, data });
  if (updated.count === 0) return (await tx.form101Version.findFirst({ where: { id: versionId, organizationId }, select: { id: true } })) ? { kind: 'locked' } : { kind: 'not_found' };
  return { kind: 'ok', row: (await tx.form101Version.findUniqueOrThrow({ where: { id: versionId } })) };
}

export function prismaForm101(client: () => PrismaClient): Form101Repository {
  return {
    createVersion: async (input) =>
      client().$transaction(async (tx) => {
        const employee = await tx.directoryEmployee.findFirst({ where: { id: input.employeeId, organizationId: input.organizationId, deletedAt: null }, select: { id: true } });
        if (!employee) return { kind: 'not_found' as const };
        const last = await tx.form101Version.aggregate({ where: { employeeId: input.employeeId, taxYear: input.taxYear }, _max: { versionNo: true } });
        const row = await tx.form101Version.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            employeeId: input.employeeId,
            taxYear: input.taxYear,
            versionNo: (last._max.versionNo ?? 0) + 1,
            supersedesId: input.supersedesId,
            status: 'DRAFT',
            rulesVersion: input.rulesVersion,
            data: json(input.data),
            carriedParts: input.carriedParts,
            confirmedParts: [],
            createdByUserId: input.createdByUserId,
            createdAt: input.at,
            updatedAt: input.at,
          },
        });
        await replaceChildren(tx, input.organizationId, row.id, input.children);
        return { kind: 'created' as const, version: toForm101Version(row) };
      }),

    getVersion: async (organizationId, versionId) => full(client(), await client().form101Version.findFirst({ where: { id: versionId, organizationId } })),

    listVersions: async (organizationId, employeeId, taxYear) => (await client().form101Version.findMany({ where: { organizationId, employeeId, ...(taxYear === undefined ? {} : { taxYear }) }, orderBy: NEWEST })).map(toForm101Version),

    listQueue: async (organizationId, page) =>
      (
        await client().form101Version.findMany({
          where: { organizationId, status: 'EMPLOYEE_SIGNED', ...(page.after ? { OR: [{ lockedAt: { gt: page.after.lockedAt } }, { lockedAt: page.after.lockedAt, id: { gt: page.after.id } }] } : {}) },
          orderBy: [{ lockedAt: 'asc' }, { id: 'asc' }],
          take: page.limit,
        })
      ).map(toForm101Version),

    listQueueAcross: async (organizationIds, limit) =>
      organizationIds.length === 0
        ? []
        : (await client().form101Version.findMany({ where: { organizationId: { in: [...organizationIds] }, status: 'EMPLOYEE_SIGNED' }, orderBy: [{ lockedAt: 'asc' }, { id: 'asc' }], take: limit })).map(toForm101Version),

    acceptedYears: async (organizationId) => client().form101Version.findMany({ where: { organizationId, status: 'ACCEPTED' }, distinct: ['employeeId', 'taxYear'], select: { employeeId: true, taxYear: true } }),

    lastAccepted: async (organizationId, employeeId) => full(client(), await client().form101Version.findFirst({ where: { organizationId, employeeId, status: 'ACCEPTED' }, orderBy: NEWEST })),

    updateDraft: async (organizationId, versionId, input) =>
      client().$transaction(async (tx) => {
        const written = await draftWrite(tx, organizationId, versionId, { data: json(input.data), confirmedParts: input.confirmedParts, updatedAt: input.at });
        if (written.kind !== 'ok') return written;
        await replaceChildren(tx, organizationId, versionId, input.children);
        return { kind: 'ok' as const, value: toForm101Version(written.row) };
      }),

    lock: async (organizationId, versionId, input) =>
      client().$transaction(async (tx) => {
        const { at, ...declaration } = input;
        const written = await draftWrite(tx, organizationId, versionId, { ...declaration, status: 'EMPLOYEE_SIGNED', employeeConfirmedAt: at, lockedAt: at, updatedAt: at });
        return written.kind === 'ok' ? { kind: 'ok' as const, value: toForm101Version(written.row) } : written;
      }),

    decide: async (organizationId, versionId, input) => {
      const { at, ...decision } = input;
      const updated = await client().form101Version.updateMany({ where: { id: versionId, organizationId, status: 'EMPLOYEE_SIGNED' }, data: { ...decision, ...(decision.status === 'ACCEPTED' ? { acceptedAt: at } : { rejectedAt: at }), updatedAt: at } });
      if (updated.count === 0) return (await client().form101Version.findFirst({ where: { id: versionId, organizationId }, select: { id: true } })) ? { kind: 'locked' as const } : { kind: 'not_found' as const };
      return { kind: 'ok' as const, value: toForm101Version(await client().form101Version.findUniqueOrThrow({ where: { id: versionId } })) };
    },

    putAttachment: async (input) =>
      client().$transaction(async (tx) => {
        const version = await tx.form101Version.findFirst({ where: { id: input.versionId, organizationId: input.organizationId }, select: { status: true } });
        if (!version) return { kind: 'not_found' as const };
        if (version.status !== 'DRAFT') return { kind: 'locked' as const };
        await tx.form101Attachment.deleteMany({ where: { versionId: input.versionId, kind: input.kind, row: input.row } });
        const row = await tx.form101Attachment.create({ data: { id: input.id, organizationId: input.organizationId, versionId: input.versionId, kind: input.kind, row: input.row, attachmentId: input.attachmentId, createdAt: input.at } });
        return { kind: 'ok' as const, value: toAttachment(row) };
      }),

    listAttachments: async (organizationId, versionId) => (await client().form101Attachment.findMany({ where: { organizationId, versionId }, orderBy: [{ kind: 'asc' }, { row: 'asc' }] })).map(toAttachment),

    completeFiles: async ({ organizationId, employeeId, files, at }) => {
      const done: string[] = [];
      for (const { id, generation } of files) {
        const flipped = await client().attachment.updateMany({ where: { id, organizationId, employeeId, kind: 'EMPLOYEE_DOCUMENT', status: 'PENDING_UPLOAD', deletedAt: null }, data: { status: 'READY', completedAt: at, objectGeneration: generation } });
        if (flipped.count > 0) done.push(id);
      }
      return done;
    },

    createInvitation: async (input) =>
      client().$transaction(async (tx) => {
        // The employee's row, locked: two invitations for one employee queue here, so the partial unique index never trips.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "directory_employees" WHERE "id" = ${input.employeeId}::uuid AND "organizationId" = ${input.organizationId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
        if (locked.length === 0) return { kind: 'not_found' as const };
        await tx.form101Invitation.updateMany({ where: { employeeId: input.employeeId, taxYear: input.taxYear, revokedAt: null }, data: { revokedAt: input.at } });
        const { at, ...fields } = input;
        const row = await tx.form101Invitation.create({ data: { ...fields, createdAt: at } });
        return { kind: 'created' as const, invitation: toInvitation(row) };
      }),

    currentInvitation: async (organizationId, employeeId, taxYear) => {
      const row = await client().form101Invitation.findFirst({ where: { organizationId, employeeId, taxYear, revokedAt: null } });
      return row ? toInvitation(row) : null;
    },

    revokeInvitations: async (organizationId, employeeId, taxYear, at) => (await client().form101Invitation.updateMany({ where: { organizationId, employeeId, taxYear, revokedAt: null }, data: { revokedAt: at } })).count > 0,

    findInvitationByDigest: async (tokenDigest) => {
      const row = await client().form101Invitation.findUnique({ where: { tokenDigest } });
      return row ? toInvitation(row) : null;
    },

    getInvitation: async (invitationId) => {
      const row = await client().form101Invitation.findUnique({ where: { id: invitationId } });
      return row ? toInvitation(row) : null;
    },

    updateInvitation: async (invitationId, patch) => {
      const updated = await client().form101Invitation.updateMany({ where: { id: invitationId }, data: patch });
      if (updated.count === 0) return null;
      return toInvitation(await client().form101Invitation.findUniqueOrThrow({ where: { id: invitationId } }));
    },
  };
}
