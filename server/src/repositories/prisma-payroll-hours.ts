import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { IsoDate } from '../dates.js';
import { decideHours, type FiledHours, type HoursWaitingRecord, type PayrollHoursRepository, type SealedHoursRecord } from '../payroll/hours/records.js';
import { eventOf, stateOf, type HoursState } from '../payroll/hours/state.js';
import type { IntegrationProvider } from './ports.js';
import { recordPartnerEvents } from './prisma-partner-events.js';
import { auditRows } from './prisma.js';

/** MUT-2431 (ADR-780): months of hours on Postgres. Only payroll/hours/ calls it. */
type Tx = Prisma.TransactionClient;

/** 300 employees, each with its own sealed value. */
const FILE_TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;

/**
 * Where each filing of a CONNECTED app stands (`payslipId`, `paidOn`: state.ts `standingOf`, in SQL) beside what the app
 * was told. A deleted employee's filing is not here, so it changes nothing and tells nobody.
 */
const standing = (scanning: boolean, where: Prisma.Sql) => Prisma.sql`
  SELECT s.* FROM (
    SELECT f."id"::text AS "id", f."organizationId"::text AS "organizationId", f."provider"::text AS "provider", f."stateVersion",
      f."announcedPayslipId"::text AS "announcedPayslipId", f."announcedPaidOn", c."payslipId", CASE WHEN c."payslipId" IS NULL THEN NULL ELSE e."occurredOn" END AS "paidOn"
    FROM "payroll_hours_filings" f
    JOIN "directory_employees" d ON d."id" = f."employeeId" AND d."deletedAt" IS NULL
    JOIN "integrations" i ON i."organizationId" = f."organizationId" AND i."provider" = f."provider" AND i."status" = 'CONNECTED'
    LEFT JOIN "payslips" p ON p."employeeId" = f."employeeId" AND p."month" = f."month" AND p."organizationId" = f."organizationId" AND p."supersededAt" IS NULL AND p."withdrawnAt" IS NULL
    LEFT JOIN "attachments" a ON a."id" = p."attachmentId" AND a."status" = 'READY' AND a."deletedAt" IS NULL
    LEFT JOIN "expenses" e ON e."id" = p."expenseId" AND e."organizationId" = f."organizationId" AND e."deletedAt" IS NULL AND e."paidWith" IS NOT NULL
    CROSS JOIN LATERAL (SELECT CASE
      WHEN a."id" IS NULL THEN NULL
      WHEN NOT ${scanning}::boolean OR a."scanStatus" = 'CLEAN' THEN p."id"::text
      WHEN a."scanStatus" = 'PENDING' THEN f."announcedPayslipId"::text
      END AS "payslipId") c
    WHERE ${where}
  ) s
  WHERE s."payslipId" IS DISTINCT FROM s."announcedPayslipId" OR s."paidOn" IS DISTINCT FROM s."announcedPaidOn"`;

/** Live employees' filings (`f`) with the live payslip (`p`) and its file (`a`). */
const WITH_PAYSLIP = Prisma.sql`"payroll_hours_filings" f
        JOIN "directory_employees" d ON d."id" = f."employeeId" AND d."deletedAt" IS NULL
        LEFT JOIN "payslips" p ON p."employeeId" = f."employeeId" AND p."month" = f."month" AND p."organizationId" = f."organizationId" AND p."supersededAt" IS NULL AND p."withdrawnAt" IS NULL
        LEFT JOIN "attachments" a ON a."id" = p."attachmentId" AND a."status" = 'READY' AND a."deletedAt" IS NULL`;
/** `SealedHoursRecord.payslipAt`. */
const payslipAt = (scanning: boolean) => Prisma.sql`CASE WHEN a."id" IS NULL OR (${scanning}::boolean AND a."scanStatus" IN ('INFECTED', 'FAILED')) THEN NULL ELSE p."uploadedAt" END`;

interface StandingRow {
  id: string;
  organizationId: string;
  provider: IntegrationProvider;
  stateVersion: number;
  announcedPayslipId: string | null;
  announcedPaidOn: IsoDate | null;
  payslipId: string | null;
  paidOn: IsoDate | null;
}

/** How many months are filed on a profile (since a time): a number for partner:move's refusal, never a figure. */
export const countFiledHours = (tx: Tx, organizationId: string, since: Date | null): Promise<number> =>
  tx.payrollHoursFiling.count({ where: { organizationId, ...(since ? { updatedAt: { gte: since } } : {}) } });

export function prismaPayrollHours(client: () => PrismaClient): PayrollHoursRepository {
  return {
    file: (input) =>
      client().$transaction(async (tx: Tx) => {
        const { organizationId, provider, month, grantId, at } = input;
        const ids = input.entries.map((e) => e.employeeId);
        // The employees' rows, locked in one order: two calls, and a payslip filed meanwhile (completePayslip), queue here.
        const staff = await tx.$queryRaw<Array<{ id: string; startOn: string; endOn: string | null }>>`
          SELECT "id"::text AS "id", "startOn", "endOn" FROM "directory_employees"
          WHERE "organizationId" = ${organizationId}::uuid AND "deletedAt" IS NULL AND "id" = ANY(${ids}::uuid[]) ORDER BY "id" FOR UPDATE`;
        const [grant] = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "accountant_grants" WHERE "id" = ${grantId}::uuid AND "organizationId" = ${organizationId}::uuid AND "status" = 'ACTIVE' FOR SHARE`;
        if (!grant) return { kind: 'accountant_changed' as const };
        const rows = await tx.payrollHoursFiling.findMany({ where: { organizationId, month, employeeId: { in: ids } }, select: { id: true, employeeId: true, version: true, figuresDigest: true, figuresSealed: true, grantId: true } });
        const existing = new Map(rows.map((r) => [r.employeeId, r]));
        const decided = decideHours(input.entries, new Map(staff.map((e) => [e.id, e])), existing, { month, grantId });
        if (decided.kind === 'refused') return decided;

        const filed: FiledHours[] = [];
        const created: Prisma.PayrollHoursFilingCreateManyInput[] = [];
        for (const entry of input.entries) {
          const outcome = decided.outcomes.get(entry.employeeId)!;
          const row = existing.get(entry.employeeId);
          const { employeeId, version, digest: figuresDigest } = entry;
          const id = row?.id ?? randomUUID();
          filed.push({ employeeId, filingId: id, version, outcome });
          if (outcome === 'filed') created.push({ id, organizationId, employeeId, month, provider, grantId, version, figuresDigest, figuresSealed: entry.seal(null), firstFiledAt: at, figuresAt: at, updatedAt: at });
          else if (outcome !== 'unchanged') {
            // A new accountant never sees what an earlier one was shown.
            const figuresSealed = entry.seal(row!.grantId === grantId ? row!.figuresSealed : null);
            await tx.payrollHoursFiling.update({ where: { id }, data: { grantId, version, figuresDigest, figuresSealed, updatedAt: at, ...(outcome === 'replaced' ? { figuresAt: at } : {}) } });
          }
        }
        if (created.length > 0) await tx.payrollHoursFiling.createMany({ data: created });
        const written = filed.filter((f) => f.outcome !== 'unchanged');
        if (written.length > 0) await tx.auditEvent.createMany({ data: auditRows(written.map((f) => input.auditFor(f)), at) });
        return { kind: 'ok' as const, filed };
      }, FILE_TX_OPTIONS),

    list: async (organizationId, provider, which) => {
      const rows = await client().payrollHoursFiling.findMany({
        where: { organizationId, provider, ...('month' in which ? { month: which.month } : { id: which.filingId }), employee: { deletedAt: null } },
        orderBy: { employeeId: 'asc' },
        select: { id: true, employeeId: true, month: true, version: true, grantId: true, figuresAt: true, stateVersion: true, announcedState: true, announcedPayslipId: true, announcedPaidOn: true },
      });
      const payslipIds = rows.flatMap((r) => (r.announcedPayslipId ? [r.announcedPayslipId] : []));
      const filedAt = new Map((payslipIds.length === 0 ? [] : await client().payslip.findMany({ where: { organizationId, id: { in: payslipIds } }, select: { id: true, uploadedAt: true } })).map((p) => [p.id, p.uploadedAt]));
      return rows.map(({ announcedState, announcedPayslipId, announcedPaidOn, ...r }) => ({ ...r, state: announcedState as HoursState, payslipFiledAt: announcedPayslipId ? (filedAt.get(announcedPayslipId) ?? null) : null, paidOn: announcedPaidOn }));
    },

    untold: async ({ organizationId = null, provider = null, scanning, after, limit }) =>
      client().$queryRaw<Array<{ id: string; organizationId: string }>>`
        SELECT t."id", t."organizationId" FROM (${standing(
          scanning,
          Prisma.sql`(${organizationId}::text IS NULL OR f."organizationId" = ${organizationId}::uuid) AND (${provider}::text IS NULL OR f."provider"::text = ${provider}::text) AND (${after}::text IS NULL OR f."id" > ${after}::uuid)`,
        )}) t ORDER BY t."id"::uuid LIMIT ${limit}`,

    tell: ({ filingId, scanning, at }) =>
      client().$transaction(async (tx) => {
        const filing = await tx.payrollHoursFiling.findUnique({ where: { id: filingId }, select: { organizationId: true, provider: true } });
        if (!filing) return false;
        // The connection, held: told and disconnected can't cross, so what is marked as told was recorded.
        const [connected] = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "integrations" WHERE "organizationId" = ${filing.organizationId}::uuid AND "provider"::text = ${filing.provider} AND "status" = 'CONNECTED' FOR SHARE`;
        if (!connected) return false;
        // The filing, locked first and compared in a statement of its own, so a second run sees what the first one told.
        await tx.$queryRaw`SELECT "id" FROM "payroll_hours_filings" WHERE "id" = ${filingId}::uuid FOR UPDATE`;
        const [row] = await tx.$queryRaw<StandingRow[]>(standing(scanning, Prisma.sql`f."id" = ${filingId}::uuid`));
        if (!row) return false;
        const now = { payslipId: row.payslipId, paidOn: row.paidOn };
        const type = eventOf({ payslipId: row.announcedPayslipId, paidOn: row.announcedPaidOn }, now);
        if (!type) return false;
        const version = row.stateVersion + 1;
        await tx.payrollHoursFiling.update({ where: { id: filingId }, data: { stateVersion: version, announcedState: stateOf(now), announcedPayslipId: now.payslipId, announcedPaidOn: now.paidOn } });
        await recordPartnerEvents(tx, { organizationId: row.organizationId, type, version, entityId: filingId, provider: row.provider, at });
        return true;
      }),

    sealedFor: (organizationId, month, grantId, scanning) =>
      client().$queryRaw<SealedHoursRecord[]>`
        SELECT f."id"::text AS "id", f."employeeId"::text AS "employeeId", f."version", f."figuresAt", f."figuresSealed", ${payslipAt(scanning)} AS "payslipAt"
        FROM ${WITH_PAYSLIP}
        WHERE f."organizationId" = ${organizationId}::uuid AND f."month" = ${month} AND f."grantId" = ${grantId}::uuid
        ORDER BY f."employeeId"`,

    filedTo: async (organizationId, month) => {
      const rows = await client().payrollHoursFiling.findMany({ where: { organizationId, month, grantId: { not: null }, employee: { deletedAt: null } }, distinct: ['grantId'], orderBy: { grantId: 'asc' }, select: { grantId: true } });
      return rows.map((r) => r.grantId!);
    },

    waiting: async ({ organizationIds, scanning }) =>
      organizationIds.length === 0
        ? []
        : client().$queryRaw<HoursWaitingRecord[]>`
            SELECT s."organizationId", s."month", s."grantId", count(*)::int AS "employees", min(s."figuresAt") AS "since" FROM (
              SELECT f."organizationId"::text AS "organizationId", f."month", f."grantId"::text AS "grantId", f."figuresAt", ${payslipAt(scanning)} AS "payslipAt"
              FROM ${WITH_PAYSLIP}
              WHERE f."organizationId" = ANY(${[...organizationIds]}::uuid[]) AND f."grantId" IS NOT NULL
            ) s
            WHERE s."payslipAt" IS NULL OR s."payslipAt" < s."figuresAt"
            GROUP BY 1, 2, 3 ORDER BY 5, 2, 3`,

    recordView: ({ organizationId, month, userId, dayStart, at, audit }) =>
      client().$transaction(async (tx) => {
        // Two reads at once (two tabs) queue here, so the second one finds the first one's row.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payroll-hours-view:${organizationId}:${month}:${userId}`}, 0))`;
        const seen = await tx.auditEvent.findFirst({
          where: { organizationId, entityType: audit.entityType, action: audit.action, actorId: userId, createdAt: { gte: dayStart }, metadata: { path: ['month'], equals: month } },
          select: { id: true },
        });
        if (seen) return false;
        await tx.auditEvent.createMany({ data: auditRows([audit], at) });
        return true;
      }),
  };
}
