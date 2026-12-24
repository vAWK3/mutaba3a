import { Prisma, type PeopleEventType, type PrismaClient } from '@prisma/client';
import { PEOPLE_EVENT_NAMES, peopleEventOfChange } from '../platform/people/events.js';
import { recordPartnerEvents } from './prisma-partner-events.js';
import { auditRows } from './prisma.js';
import type { AuditEventInput, DirectoryEmployeeRecord, DirectoryPatch, DirectoryWriteResult, PeopleRepository } from './ports.js';

/**
 * MUT-1882 (ADR-543, Mthool ADR 0001): the people directory on Postgres: `directory_employees` and its change feed
 * `people_events`. Payroll (prisma-payroll.ts) reads and writes the same rows and records its changes the same way.
 */

export type Tx = Prisma.TransactionClient;

const isUniqueViolation = (err: unknown): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/**
 * The feed row and the connected apps' notices (MUT-1822), in the same transaction as the change: ids and a type only.
 * The notice's version is the feed row's `seq`: it only grows, and two changes of one employee are ordered by its row lock.
 */
export async function recordPeopleEvent(tx: Tx, organizationId: string, employeeId: string, type: PeopleEventType, at: Date): Promise<void> {
  const { seq } = await tx.peopleEvent.create({ data: { organizationId, employeeId, type, occurredAt: at }, select: { seq: true } });
  await recordPartnerEvents(tx, { organizationId, type: PEOPLE_EVENT_NAMES[type], version: seq, entityId: employeeId, at });
}

/** Who already holds the ID number; asked after the unique key refused a write, so outside its transaction. */
export async function holderOfIdNumber(db: PrismaClient, organizationId: string, idNumberDigest: string | null | undefined): Promise<DirectoryEmployeeRecord | null> {
  if (!idNumberDigest) return null;
  return db.directoryEmployee.findFirst({ where: { organizationId, idNumberDigest, deletedAt: null } });
}

const toDirectoryEmployee = (row: DirectoryEmployeeRecord): DirectoryEmployeeRecord => ({ ...row });

export function prismaPeople(client: () => PrismaClient): PeopleRepository {
  return {
    create: async (input): Promise<DirectoryWriteResult> => {
      const { at, audit, ...fields } = input;
      try {
        const created = await client().$transaction(async (tx) => {
          const row = await tx.directoryEmployee.create({ data: { ...fields, createdAt: at, updatedAt: at, payroll: { create: { organizationId: fields.organizationId, position: null } } } });
          await recordPeopleEvent(tx, row.organizationId, row.id, 'EMPLOYEE_CREATED', at);
          await tx.auditEvent.createMany({ data: auditRows(audit.map((r: AuditEventInput) => ({ ...r, entityId: r.entityId ?? row.id })), at) });
          return row;
        });
        return { kind: 'ok', employee: toDirectoryEmployee(created) };
      } catch (err) {
        if (isUniqueViolation(err)) return { kind: 'duplicate_id', existing: await holderOfIdNumber(client(), fields.organizationId, fields.idNumberDigest) };
        throw err;
      }
    },

    update: async (input): Promise<DirectoryWriteResult> => {
      try {
        return await client().$transaction(async (tx): Promise<DirectoryWriteResult> => {
          const before = await tx.directoryEmployee.findFirst({ where: { id: input.employeeId, organizationId: input.organizationId, deletedAt: null }, select: { endOn: true } });
          if (!before) return { kind: 'not_found' };
          const patch: DirectoryPatch = input.patch;
          const row = await tx.directoryEmployee.update({ where: { id: input.employeeId }, data: { ...patch, updatedAt: input.at } });
          const event = peopleEventOfChange(before, patch);
          if (event) await recordPeopleEvent(tx, input.organizationId, input.employeeId, event, input.at);
          if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...input.audit], input.at) });
          return { kind: 'ok', employee: toDirectoryEmployee(row) };
        });
      } catch (err) {
        if (isUniqueViolation(err)) return { kind: 'duplicate_id', existing: await holderOfIdNumber(client(), input.organizationId, input.patch.idNumberDigest) };
        throw err;
      }
    },

    get: async (organizationId, employeeId) => {
      const row = await client().directoryEmployee.findFirst({ where: { id: employeeId, organizationId, deletedAt: null } });
      return row ? toDirectoryEmployee(row) : null;
    },

    list: async (organizationId, page) =>
      (await client().directoryEmployee.findMany({ where: { organizationId, deletedAt: null, ...(page.afterId ? { id: { gt: page.afterId } } : {}) }, orderBy: { id: 'asc' }, take: page.limit })).map(toDirectoryEmployee),

    listEvents: async (organizationId, page) =>
      (await client().peopleEvent.findMany({ where: { organizationId, seq: { gt: page.afterSeq } }, orderBy: { seq: 'asc' }, take: page.limit })).map((row) => ({
        seq: row.seq,
        organizationId: row.organizationId,
        employeeId: row.employeeId,
        type: row.type,
        occurredAt: row.occurredAt,
      })),
  };
}
