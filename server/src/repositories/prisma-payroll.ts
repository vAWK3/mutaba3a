import { Prisma, type PeopleEventType, type PrismaClient } from '@prisma/client';
import { addMonths, endOfMonth, type IsoDate, type IsoMonth } from '../dates.js';
import { presetNameKeys } from '../expenses/presets.js';
import { PAYROLL_FILE_KINDS } from './memory-payroll.js';
import { peopleEventOfChange } from '../platform/people/events.js';
import { holderOfIdNumber, recordPeopleEvent } from './prisma-people.js';
import { auditRows } from './prisma.js';
import type { AuditEventInput, EmployeeChecklistItemRecord, EmployeeUploadLinkRecord, EmployeePatch, EmployeeRecord, EmployeeWriteResult, NewChecklistItem, PayrollFileKind, PayrollFileRecord, PayrollRepository, PayslipRecord } from './ports.js';

/**
 * MUT-992 (epic MUT-989, ADR-395, ADR-396): payroll on Postgres. Employees and their checklist items in their own tables;
 * their files are rows of `attachments` of the payroll kinds with `employeeId` set, so the MUT-56 scan sweep and the
 * profile purge cover them unchanged, while `attachments`' own repository never reads those kinds.
 */

type Tx = Prisma.TransactionClient;

const isUniqueViolation = (err: unknown): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** MUT-1575: a live (not superseded, not withdrawn) payslip proves the expense `e`. */
const LIVE_PAYSLIP_FOR_EXPENSE = Prisma.sql`EXISTS (SELECT 1 FROM "payslips" p WHERE p."expenseId" = e."id" AND p."supersededAt" IS NULL AND p."withdrawnAt" IS NULL)`;

/** MUT-1575: the Salaries preset's name, in any language, is the category's `nameKey`. */
const salariesNameKeys = (): string[] => presetNameKeys('salaries');

const auditData = (rows: readonly AuditEventInput[], at: Date) => auditRows([...rows], at);

/** The directory row plus MTB3A's payroll extension, in the shape payroll has always read (MUT-1882). */
type DirectoryRow = Prisma.DirectoryEmployeeGetPayload<{ include: { payroll: { select: { position: true } } } }>;
const WITH_PAYROLL = { payroll: { select: { position: true } } } as const;

const toEmployee = (row: DirectoryRow): EmployeeRecord => {
  const { payroll, ...directory } = row;
  return { ...directory, position: payroll?.position ?? null };
};

/** Which event a payroll patch makes; the job title is payroll's own and never reaches the directory's feed. */
function eventOfPatch(before: { endOn: string | null }, patch: EmployeePatch): PeopleEventType | null {
  const { position: _position, ...identity } = patch;
  void _position;
  return peopleEventOfChange(before, identity);
}

const toItem = (row: EmployeeChecklistItemRecord): EmployeeChecklistItemRecord => ({ ...row });

interface FileRow {
  id: string;
  organizationId: string;
  employeeId: string | null;
  kind: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  status: 'PENDING_UPLOAD' | 'READY';
  createdAt: Date;
  completedAt: Date | null;
  deletedAt: Date | null;
  scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED';
  objectGeneration: string | null;
  scanAttempts: number;
  scanLeaseUntil: Date | null;
  scanQueuedAt: Date | null;
  scannedAt: Date | null;
  scanEngine: string | null;
}

function toFile(row: FileRow): PayrollFileRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    employeeId: row.employeeId!,
    kind: row.kind as PayrollFileKind,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    storageKey: row.storageKey,
    status: row.status,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
    deletedAt: row.deletedAt,
    scanStatus: row.scanStatus,
    objectGeneration: row.objectGeneration,
    scanAttempts: row.scanAttempts,
    scanLeaseUntil: row.scanLeaseUntil,
    scanQueuedAt: row.scanQueuedAt,
    scannedAt: row.scannedAt,
    scanEngine: row.scanEngine,
  };
}

/** Only rows payroll owns: a payroll kind and an employee. */
const PAYROLL_FILE = { kind: { in: [...PAYROLL_FILE_KINDS] }, employeeId: { not: null } } satisfies Prisma.AttachmentWhereInput;

const toPayslip = (row: PayslipRecord): PayslipRecord => ({ ...row });

const toLink = (row: EmployeeUploadLinkRecord): EmployeeUploadLinkRecord => ({ ...row });

/** Revokes the employee's links not yet revoked, one audit row each. */
async function revokeLinks(tx: Tx, organizationId: string, employeeId: string, at: Date, revokedAudit: AuditEventInput): Promise<number> {
  const live = await tx.employeeUploadLink.findMany({ where: { organizationId, employeeId, revokedAt: null }, select: { id: true } });
  if (live.length === 0) return 0;
  await tx.employeeUploadLink.updateMany({ where: { id: { in: live.map((l) => l.id) }, revokedAt: null }, data: { revokedAt: at } });
  await tx.auditEvent.createMany({ data: auditData(live.map((l) => ({ ...revokedAudit, entityId: l.id })), at) });
  return live.length;
}

async function addMissingItems(tx: Tx, organizationId: string, employeeId: string, items: readonly NewChecklistItem[]): Promise<void> {
  if (items.length === 0) return;
  await tx.employeeChecklistItem.createMany({ data: items.map((item) => ({ organizationId, employeeId, ...item })), skipDuplicates: true });
}


export function prismaPayroll(client: () => PrismaClient): PayrollRepository {
  const liveEmployee = (tx: Tx | PrismaClient, organizationId: string, employeeId: string) => tx.directoryEmployee.findFirst({ where: { id: employeeId, organizationId, deletedAt: null }, include: WITH_PAYROLL });

  return {
    createEmployee: async (input): Promise<EmployeeWriteResult> => {
      const { items, at, audit, position, ...fields } = input;
      try {
        const employee = await client().$transaction(async (tx) => {
          const created = await tx.directoryEmployee.create({ data: { ...fields, createdAt: at, updatedAt: at, payroll: { create: { organizationId: fields.organizationId, position } } }, include: WITH_PAYROLL });
          await recordPeopleEvent(tx, created.organizationId, created.id, 'EMPLOYEE_CREATED', at);
          await addMissingItems(tx, created.organizationId, created.id, items);
          await tx.auditEvent.createMany({ data: auditData(audit.map((row) => ({ ...row, entityId: row.entityId ?? created.id })), at) });
          return created;
        });
        return { kind: 'ok', employee: toEmployee(employee) };
      } catch (err) {
        if (isUniqueViolation(err)) return { kind: 'duplicate_id', existing: await holderOfIdNumber(client(), fields.organizationId, fields.idNumberDigest) };
        throw err;
      }
    },

    updateEmployee: async (input): Promise<EmployeeWriteResult> => {
      try {
        return await client().$transaction(async (tx): Promise<EmployeeWriteResult> => {
          const before = await tx.directoryEmployee.findFirst({ where: { id: input.employeeId, organizationId: input.organizationId, deletedAt: null }, select: { endOn: true } });
          if (!before) return { kind: 'not_found' };
          const { position, ...identity } = input.patch;
          await tx.directoryEmployee.update({ where: { id: input.employeeId }, data: { ...identity, updatedAt: input.at } });
          if (position !== undefined) await tx.employeePayroll.upsert({ where: { employeeId: input.employeeId }, create: { employeeId: input.employeeId, organizationId: input.organizationId, position }, update: { position } });
          const event = eventOfPatch(before, input.patch);
          if (event) await recordPeopleEvent(tx, input.organizationId, input.employeeId, event, input.at);
          await addMissingItems(tx, input.organizationId, input.employeeId, input.addItems);
          if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditData(input.audit, input.at) });
          const employee = await tx.directoryEmployee.findUniqueOrThrow({ where: { id: input.employeeId }, include: WITH_PAYROLL });
          return { kind: 'ok', employee: toEmployee(employee) };
        });
      } catch (err) {
        if (isUniqueViolation(err)) return { kind: 'duplicate_id', existing: await holderOfIdNumber(client(), input.organizationId, input.patch.idNumberDigest) };
        throw err;
      }
    },

    deleteEmployee: async (input) =>
      client().$transaction(async (tx) => {
        const { count } = await tx.directoryEmployee.updateMany({
          where: { id: input.employeeId, organizationId: input.organizationId, deletedAt: null },
          data: { deletedAt: input.at, updatedAt: input.at, idNumberSealed: null, idNumberDigest: null, idNumberLast4: null },
        });
        if (count !== 1) return false;
        await recordPeopleEvent(tx, input.organizationId, input.employeeId, 'EMPLOYEE_ENDED', input.at);
        if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditData(input.audit, input.at) });
        return true;
      }),

    getEmployee: async (organizationId, employeeId) => {
      const row = await liveEmployee(client(), organizationId, employeeId);
      return row ? toEmployee(row) : null;
    },

    listEmployees: async (organizationId) =>
      (await client().directoryEmployee.findMany({ where: { organizationId, deletedAt: null }, include: WITH_PAYROLL, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }] })).map(toEmployee),

    countActiveEmployees: (organizationId, today) => client().directoryEmployee.count({ where: { organizationId, deletedAt: null, OR: [{ endOn: null }, { endOn: { gte: today } }] } }),

    listItems: async (organizationId, employeeId) =>
      (await client().employeeChecklistItem.findMany({ where: { organizationId, employeeId }, orderBy: [{ group: 'asc' }, { sortOrder: 'asc' }] })).map(toItem),

    itemsOf: async (organizationId, employeeIds) => {
      const out = new Map<string, EmployeeChecklistItemRecord[]>(employeeIds.map((id) => [id, []]));
      if (employeeIds.length === 0) return out;
      const rows = await client().employeeChecklistItem.findMany({ where: { organizationId, employeeId: { in: [...employeeIds] } }, orderBy: [{ group: 'asc' }, { sortOrder: 'asc' }] });
      for (const row of rows) out.get(row.employeeId)?.push(toItem(row));
      return out;
    },

    setItemStatus: async (input) =>
      client().$transaction(async (tx) => {
        if (!(await liveEmployee(tx, input.organizationId, input.employeeId))) return { kind: 'not_found' as const };
        const item = await tx.employeeChecklistItem.findFirst({ where: { organizationId: input.organizationId, employeeId: input.employeeId, itemKey: input.itemKey } });
        if (!item) return { kind: 'not_found' as const };
        if (input.status === 'CONFIRMED' && !item.attachmentId) return { kind: 'no_file' as const };
        const status = input.status === 'PENDING' ? (item.attachmentId ? 'UPLOADED' : 'PENDING') : input.status;
        const updated = await tx.employeeChecklistItem.update({ where: { id: item.id }, data: { status, statusByUserId: input.userId, statusAt: input.at } });
        if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditData(input.audit, input.at) });
        return { kind: 'ok' as const, item: toItem(updated) };
      }),

    startFile: async (input) =>
      toFile(
        await client().attachment.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            employeeId: input.employeeId,
            kind: input.kind,
            filename: input.filename,
            mimeType: input.mimeType,
            sizeBytes: input.sizeBytes,
            storageKey: input.storageKey,
            status: 'PENDING_UPLOAD',
            requestId: input.requestId,
            createdAt: input.at,
          },
        }),
      ),

    getFile: async (organizationId, fileId) => {
      const row = await client().attachment.findFirst({ where: { id: fileId, organizationId, deletedAt: null, ...PAYROLL_FILE } });
      return row ? toFile(row) : null;
    },

    completeItemFile: async (input) =>
      client().$transaction(async (tx) => {
        if (!(await liveEmployee(tx, input.organizationId, input.employeeId))) return { kind: 'not_found' as const };
        const item = await tx.employeeChecklistItem.findFirst({ where: { organizationId: input.organizationId, employeeId: input.employeeId, itemKey: input.itemKey } });
        const file = await tx.attachment.findFirst({ where: { id: input.fileId, organizationId: input.organizationId, employeeId: input.employeeId, kind: 'EMPLOYEE_DOCUMENT', deletedAt: null } });
        if (!item || !file) return { kind: 'not_found' as const };
        if (item.attachmentId === file.id && file.status === 'READY') return { kind: 'ok' as const, item: toItem(item), file: toFile(file) };
        // MUT-56 (OV-7): the generation rides the same conditional UPDATE as the flip.
        await tx.attachment.updateMany({ where: { id: file.id, status: 'PENDING_UPLOAD' }, data: { status: 'READY', completedAt: input.at, objectGeneration: input.generation } });
        if (item.attachmentId && item.attachmentId !== file.id) {
          await tx.attachment.updateMany({ where: { id: item.attachmentId, organizationId: input.organizationId, deletedAt: null }, data: { deletedAt: input.at } });
        }
        const updated = await tx.employeeChecklistItem.update({ where: { id: item.id }, data: { attachmentId: file.id, status: 'UPLOADED', statusByUserId: input.userId, statusAt: input.at } });
        if (input.linkId) await tx.employeeUploadLink.updateMany({ where: { id: input.linkId, employeeId: input.employeeId }, data: { uploadsCount: { increment: 1 }, lastUsedAt: input.at } });
        if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditData(input.audit, input.at) });
        return { kind: 'ok' as const, item: toItem(updated), file: toFile(await tx.attachment.findUniqueOrThrow({ where: { id: file.id } })) };
      }),

    listFiles: async (organizationId, employeeId) =>
      (await client().attachment.findMany({ where: { organizationId, employeeId, deletedAt: null, kind: { in: [...PAYROLL_FILE_KINDS] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toFile),

    createUploadLink: async (input) =>
      client().$transaction(async (tx) => {
        // The employee's row, locked: two creates for one employee queue here, so the partial unique index never trips.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "directory_employees" WHERE "id" = ${input.employeeId}::uuid AND "organizationId" = ${input.organizationId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
        if (locked.length === 0) return { kind: 'not_found' as const };
        await revokeLinks(tx, input.organizationId, input.employeeId, input.at, input.revokedAudit);
        const link = await tx.employeeUploadLink.create({ data: { id: input.id, organizationId: input.organizationId, employeeId: input.employeeId, tokenDigest: input.tokenDigest, expiresAt: input.expiresAt, createdByUserId: input.createdByUserId, createdAt: input.at } });
        if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditData(input.audit.map((row) => ({ ...row, entityId: row.entityId ?? link.id })), input.at) });
        return { kind: 'ok' as const, link: toLink(link) };
      }),

    revokeUploadLinks: async (input) => client().$transaction((tx) => revokeLinks(tx, input.organizationId, input.employeeId, input.at, input.revokedAudit)),

    currentUploadLink: async (organizationId, employeeId) => {
      const row = await client().employeeUploadLink.findFirst({ where: { organizationId, employeeId, revokedAt: null } });
      return row ? toLink(row) : null;
    },

    findUploadLinkByDigest: async (tokenDigest) => {
      const row = await client().employeeUploadLink.findUnique({ where: { tokenDigest } });
      return row ? toLink(row) : null;
    },

    completePayslip: async (input) => {
      try {
        return await client().$transaction(async (tx) => {
          // The employee's row, locked: two uploads for one employee queue here, so the partial unique index never trips.
          const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "directory_employees" WHERE "id" = ${input.employeeId}::uuid AND "organizationId" = ${input.organizationId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
          if (locked.length === 0) return { kind: 'not_found' as const };
          const file = await tx.attachment.findFirst({ where: { id: input.fileId, organizationId: input.organizationId, employeeId: input.employeeId, kind: 'PAYSLIP', deletedAt: null } });
          if (!file) return { kind: 'not_found' as const };
          const existing = await tx.payslip.findUnique({ where: { id: file.id } });
          if (existing) return existing.employeeId === input.employeeId && existing.month === input.month ? { kind: 'ok' as const, payslip: toPayslip(existing), file: toFile(file), replacedPayslipId: null, filed: false } : { kind: 'not_found' as const };
          if (file.status !== 'READY') await tx.attachment.updateMany({ where: { id: file.id, status: 'PENDING_UPLOAD' }, data: { status: 'READY', completedAt: input.at, objectGeneration: input.generation } });
          const previous = await tx.payslip.findFirst({ where: { employeeId: input.employeeId, month: input.month, supersededAt: null, withdrawnAt: null } });
          if (previous) await tx.payslip.update({ where: { id: previous.id }, data: { supersededAt: input.at } });
          // A replacement proves the same salary expense (ADR-628 d3): the earlier row gives its link up first (one live payslip per expense).
          const inherited = previous?.expenseId ?? null;
          if (previous && inherited) await tx.payslip.update({ where: { id: previous.id }, data: { expenseId: null } });
          const payslip = await tx.payslip.create({ data: { id: file.id, organizationId: input.organizationId, employeeId: input.employeeId, month: input.month, attachmentId: file.id, uploadedByUserId: input.userId, uploadedAt: input.at, expenseId: inherited } });
          const audit = previous ? { ...input.replaced, metadata: { ...input.replaced.metadata, replacedPayslipId: previous.id } } : input.uploaded;
          await tx.auditEvent.createMany({ data: auditData([{ ...audit, entityId: payslip.id }], input.at) });
          return { kind: 'ok' as const, payslip: toPayslip(payslip), file: toFile(await tx.attachment.findUniqueOrThrow({ where: { id: file.id } })), replacedPayslipId: previous?.id ?? null, filed: true };
        });
      } catch (err) {
        if (isUniqueViolation(err)) return { kind: 'conflict' as const };
        throw err;
      }
    },

    getPayslip: async (organizationId, payslipId) => {
      const row = await client().payslip.findFirst({ where: { id: payslipId, organizationId } });
      return row ? toPayslip(row) : null;
    },

    listLivePayslips: async (organizationId, employeeId) => {
      const rows = await client().payslip.findMany({ where: { organizationId, employeeId, supersededAt: null, withdrawnAt: null }, orderBy: [{ month: 'desc' }, { id: 'asc' }] });
      if (rows.length === 0) return [];
      const files = await client().attachment.findMany({ where: { id: { in: rows.map((r) => r.attachmentId) }, organizationId, deletedAt: null, ...PAYROLL_FILE } });
      const byId = new Map(files.map((f) => [f.id, toFile(f)]));
      const expenseIds = rows.flatMap((r) => (r.expenseId ? [r.expenseId] : []));
      const paidOf = new Map((expenseIds.length === 0 ? [] : await client().expense.findMany({ where: { organizationId, id: { in: expenseIds }, deletedAt: null }, select: { id: true, paidWith: true } })).map((e) => [e.id, e.paidWith !== null]));
      return rows.map((r) => ({ payslip: toPayslip(r), file: byId.get(r.attachmentId) ?? null, salary: r.expenseId && paidOf.has(r.expenseId) ? { expenseId: r.expenseId, paid: paidOf.get(r.expenseId) === true } : null }));
    },

    withdrawPayslip: async (input) =>
      client().$transaction(async (tx) => {
        if (!(await liveEmployee(tx, input.organizationId, input.employeeId))) return false;
        const { count } = await tx.payslip.updateMany({ where: { id: input.payslipId, organizationId: input.organizationId, employeeId: input.employeeId, supersededAt: null, withdrawnAt: null }, data: { withdrawnAt: input.at } });
        if (count !== 1) return false;
        await tx.auditEvent.createMany({ data: auditData([{ ...input.audit, entityId: input.payslipId }], input.at) });
        return true;
      }),

    monthStatusOf: async (organizationIds, month, monthStart, monthEnd) => {
      const out = new Map<string, { active: number; withPayslip: number; paid: number }>();
      if (organizationIds.length === 0) return out;
      const activeEmployee = { deletedAt: null, startOn: { lte: monthEnd }, OR: [{ endOn: null }, { endOn: { gte: monthStart } }] } satisfies Prisma.DirectoryEmployeeWhereInput;
      // Two grouped reads however many profiles: the active employees, and the live payslips of active employees.
      const [active, filed, paid] = await Promise.all([
        client().directoryEmployee.groupBy({ by: ['organizationId'], where: { organizationId: { in: [...organizationIds] }, ...activeEmployee }, _count: { _all: true } }),
        client().payslip.groupBy({ by: ['organizationId'], where: { organizationId: { in: [...organizationIds] }, month, supersededAt: null, withdrawnAt: null, employee: activeEmployee }, _count: { _all: true } }),
        // MUT-1575: of those, the payslips whose salary expense says how it was paid.
        client().payslip.groupBy({ by: ['organizationId'], where: { organizationId: { in: [...organizationIds] }, month, supersededAt: null, withdrawnAt: null, employee: activeEmployee, expense: { is: { deletedAt: null, paidWith: { not: null } } } }, _count: { _all: true } }),
      ]);
      for (const row of active) out.set(row.organizationId, { active: row._count._all, withPayslip: 0, paid: 0 });
      for (const row of paid) {
        const entry = out.get(row.organizationId);
        if (entry) entry.paid = row._count._all;
      }
      for (const row of filed) {
        const entry = out.get(row.organizationId);
        if (entry) entry.withPayslip = row._count._all;
      }
      return out;
    },

    linkPayslipExpense: async (input) =>
      client().$transaction(async (tx) => {
        if (!(await liveEmployee(tx, input.organizationId, input.employeeId))) return { kind: 'not_found' as const };
        const payslip = await tx.payslip.findFirst({ where: { id: input.payslipId, organizationId: input.organizationId, employeeId: input.employeeId, supersededAt: null, withdrawnAt: null } });
        if (!payslip) return { kind: 'not_found' as const };
        if (payslip.expenseId === input.expenseId) return { kind: 'ok' as const, payslip: toPayslip(payslip) };
        if (payslip.expenseId !== null) return { kind: 'linked_elsewhere' as const };
        const expense = await tx.expense.findFirst({ where: { id: input.expenseId, organizationId: input.organizationId, deletedAt: null }, select: { id: true } });
        if (!expense) return { kind: 'expense_not_found' as const };
        try {
          const linked = await tx.payslip.update({ where: { id: payslip.id }, data: { expenseId: expense.id } });
          await tx.auditEvent.createMany({ data: auditData([{ ...input.audit, entityId: payslip.id }], input.at) });
          return { kind: 'ok' as const, payslip: toPayslip(linked) };
        } catch (err) {
          // The partial unique index: another live payslip already proves this expense.
          if (isUniqueViolation(err)) return { kind: 'linked_elsewhere' as const };
          throw err;
        }
      }),

    salaryCandidates: async (organizationId, input) => {
      const from = `${input.month}-01` as IsoDate;
      const to = endOfMonth(`${addMonths(input.month as IsoMonth, 1)}-01` as IsoDate);
      const rows = await client().$queryRaw<Array<{ id: string; occurredOn: string }>>`
        SELECT e."id"::text AS "id", e."occurredOn" AS "occurredOn" FROM "expenses" e
        JOIN "expense_categories" c ON c."id" = e."categoryId"
        WHERE e."organizationId" = ${organizationId}::uuid AND e."deletedAt" IS NULL AND e."approval" = 'APPROVED'
          AND e."billPaymentId" IS NULL AND e."currency" = ${input.currency} AND e."amountMinor" = ${input.amountMinor}
          AND e."occurredOn" >= ${from} AND e."occurredOn" <= ${to}
          AND c."nameKey" = ANY(${salariesNameKeys()}::text[]) AND NOT ${LIVE_PAYSLIP_FOR_EXPENSE}
        ORDER BY e."occurredOn" ASC, e."id" ASC LIMIT 5`;
      return rows.map((r) => ({ id: r.id, occurredOn: r.occurredOn as IsoDate }));
    },

    salariesWithoutPayslip: async (organizationId, range) => {
      const rows = await client().$queryRaw<Array<{ id: string; occurredOn: string }>>`
        SELECT e."id"::text AS "id", e."occurredOn" AS "occurredOn" FROM "expenses" e
        JOIN "expense_categories" c ON c."id" = e."categoryId"
        WHERE e."organizationId" = ${organizationId}::uuid AND e."deletedAt" IS NULL AND e."approval" = 'APPROVED'
          AND e."billPaymentId" IS NULL AND e."occurredOn" >= ${range.from} AND e."occurredOn" <= ${range.to}
          AND c."nameKey" = ANY(${salariesNameKeys()}::text[]) AND NOT ${LIVE_PAYSLIP_FOR_EXPENSE}
        ORDER BY e."occurredOn" DESC, e."id" DESC`;
      return rows.map((r) => ({ id: r.id, occurredOn: r.occurredOn as IsoDate }));
    },

    employeesByIdDigest: async (organizationId, digests) => {
      if (digests.length === 0) return [];
      const rows = await client().directoryEmployee.findMany({ where: { organizationId, deletedAt: null, idNumberDigest: { in: [...digests] } }, select: { id: true, idNumberDigest: true } });
      return rows.flatMap((r) => (r.idNumberDigest ? [{ id: r.id, idNumberDigest: r.idNumberDigest }] : []));
    },

    listPurgeable: async (input) =>
      client().directoryEmployee.findMany({ where: { endOn: { lte: input.endedOnOrBefore } }, orderBy: [{ endOn: 'asc' }, { id: 'asc' }], take: input.limit, select: { id: true, organizationId: true } }),

    claimForPurge: async (input) =>
      client().$transaction(async (tx) => {
        // The end day is part of the predicate: a re-hire committed first leaves nothing to claim (the update re-checks it under the row lock).
        const { count } = await tx.directoryEmployee.updateMany({
          where: { id: input.employeeId, organizationId: input.organizationId, deletedAt: null, endOn: { lte: input.endedOnOrBefore } },
          data: { deletedAt: input.at, updatedAt: input.at, idNumberSealed: null, idNumberDigest: null, idNumberLast4: null },
        });
        if (count === 1) return true;
        return (await tx.directoryEmployee.count({ where: { id: input.employeeId, organizationId: input.organizationId, deletedAt: { not: null }, endOn: { lte: input.endedOnOrBefore } } })) === 1;
      }),

    listFileKeys: async (organizationId, employeeId) =>
      (await client().attachment.findMany({ where: { organizationId, employeeId, kind: { in: [...PAYROLL_FILE_KINDS] } }, select: { storageKey: true } })).map((row) => row.storageKey),

    purgeEmployee: async (input) =>
      client().$transaction(async (tx) => {
        const payslips = await tx.payslip.count({ where: { organizationId: input.organizationId, employeeId: input.employeeId } });
        const { count } = await tx.directoryEmployee.deleteMany({ where: { id: input.employeeId, organizationId: input.organizationId, deletedAt: { not: null }, endOn: { lte: input.endedOnOrBefore } } });
        if (count !== 1) return null;
        const files = await tx.attachment.deleteMany({ where: { organizationId: input.organizationId, employeeId: input.employeeId, kind: { in: [...PAYROLL_FILE_KINDS] } } });
        await tx.auditEvent.createMany({ data: auditData([input.audit], input.at) });
        return { files: files.count, payslips };
      }),

    recordIdView: async (input) => {
      const seen = await client().auditEvent.findFirst({
        where: { organizationId: input.organizationId, entityType: input.audit.entityType, entityId: input.employeeId, action: input.audit.action, actorId: input.userId, createdAt: { gte: input.dayStart } },
        select: { id: true },
      });
      if (seen) return false;
      await client().auditEvent.create({ data: auditData([input.audit], input.at)[0]! });
      return true;
    },
  };
}
