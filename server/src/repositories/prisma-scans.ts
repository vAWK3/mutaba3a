import { Prisma, type PrismaClient } from '@prisma/client';
import type { ScanKind, ScanReport, ScanRepository, ScanStatus, ScanTarget } from './ports.js';

/**
 * MUT-56: the malware scan's state machine over the file tables (`attachments`, `expense_receipts`, and MUT-507's
 * `income_invoices`). Every claim is one statement (D7: a CTE with FOR UPDATE SKIP LOCKED through $queryRaw, because
 * Postgres has no UPDATE ... FOR UPDATE SKIP LOCKED), so overlapping sweeps never scan a row twice.
 */
const TABLES = { attachment: Prisma.raw('"attachments"'), expense_receipt: Prisma.raw('"expense_receipts"'), income_invoice: Prisma.raw('"income_invoices"'), thread_file: Prisma.raw('"support_message_files"') } as const;
const KINDS: ScanKind[] = ['attachment', 'expense_receipt', 'income_invoice', 'thread_file'];
/**
 * When a row's bytes are live and worth a scan: a READY, undeleted file; MUT-507: an inbox item To review or approved
 * (it has no deletedAt; discarded and moved items are never scanned, and one still uploading has no bytes yet).
 */
const LIVE = {
  attachment: Prisma.sql`"status" = 'READY' AND "deletedAt" IS NULL`,
  expense_receipt: Prisma.sql`"status" = 'READY' AND "deletedAt" IS NULL`,
  income_invoice: Prisma.sql`"status" IN ('TO_REVIEW', 'APPROVED')`,
  // MUT-1714: a READY file on a conversation message (or waiting to be sent); no deletedAt: an unsent one is pruned.
  thread_file: Prisma.sql`"status" = 'READY'`,
} as const;
const INCOME_LIVE = { in: ['TO_REVIEW', 'APPROVED'] };
const STATUSES: ScanStatus[] = ['PENDING', 'CLEAN', 'INFECTED', 'FAILED'];

interface Row {
  id: string;
  organizationId: string;
  storageKey: string;
  objectGeneration: string | null;
  scanAttempts: number;
  scanQueuedAt: Date | null;
  filename: string;
}

/** A copied object (a moved receipt) is a new object: it is scanned again, from the start (receipts only). */
export function RESCAN_AFTER_COPY() {
  // MUT-1332: and gets its own thumbnail once CLEAN again (the old one goes with the old key).
  return { scanStatus: 'PENDING' as const, objectGeneration: null, scanAttempts: 0, scanLeaseUntil: null, scanQueuedAt: null, scannedAt: null, scanEngine: null, thumbnailKey: null, thumbnailStatus: null, thumbnailAt: null };
}

function target(kind: ScanKind, row: Row, now: Date): ScanTarget {
  return { kind, id: row.id, organizationId: row.organizationId, storageKey: row.storageKey, objectGeneration: row.objectGeneration, scanAttempts: row.scanAttempts, scanQueuedAt: row.scanQueuedAt ?? now, filename: row.filename };
}

export function prismaScans(client: () => PrismaClient): ScanRepository {
  const claimOne = async (kind: ScanKind, now: Date, leaseUntil: Date): Promise<ScanTarget | null> => {
    const table = TABLES[kind];
    const rows = await client().$queryRaw<Row[]>`
      WITH c AS (
        SELECT "id" FROM ${table}
        WHERE "scanStatus" = 'PENDING' AND ${LIVE[kind]} AND "storageKey" <> ''
          AND ("scanLeaseUntil" IS NULL OR "scanLeaseUntil" < ${now}::timestamp)
        ORDER BY "scanQueuedAt" ASC NULLS FIRST, "id"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE ${table} t
      SET "scanLeaseUntil" = ${leaseUntil}::timestamp, "scanAttempts" = t."scanAttempts" + 1, "scanQueuedAt" = COALESCE(t."scanQueuedAt", ${now}::timestamp)
      FROM c WHERE t."id" = c."id"
      RETURNING t."id", t."organizationId", t."storageKey", t."objectGeneration", t."scanAttempts", t."scanQueuedAt", t."filename"`;
    const row = rows[0];
    return row ? target(kind, row, now) : null;
  };

  const countsOf = async (kind: ScanKind): Promise<Record<ScanStatus, number>> => {
    const rows = await client().$queryRaw<Array<{ scanStatus: ScanStatus; n: bigint }>>`SELECT "scanStatus", count(*) AS n FROM ${TABLES[kind]} WHERE ${LIVE[kind]} GROUP BY "scanStatus"`;
    const out = { PENDING: 0, CLEAN: 0, INFECTED: 0, FAILED: 0 };
    for (const r of rows) out[r.scanStatus] = Number(r.n);
    return out;
  };

  return {
    claimNext: async (now, leaseMs) => {
      const leaseUntil = new Date(now.getTime() + leaseMs);
      for (const kind of KINDS) {
        const found = await claimOne(kind, now, leaseUntil);
        if (found) return found;
      }
      return null;
    },
    failExhausted: async (now, maxAttempts, maxAgeMs) => {
      const oldest = new Date(now.getTime() - maxAgeMs);
      const failed: ScanTarget[] = [];
      for (const kind of KINDS) {
        const rows = await client().$queryRaw<Row[]>`
          UPDATE ${TABLES[kind]} SET "scanStatus" = 'FAILED', "scanLeaseUntil" = NULL
          WHERE "scanStatus" = 'PENDING' AND ${LIVE[kind]}
            AND ("scanAttempts" >= ${maxAttempts}::int OR "scanQueuedAt" < ${oldest}::timestamp)
            AND ("scanLeaseUntil" IS NULL OR "scanLeaseUntil" < ${now}::timestamp)
          RETURNING "id", "organizationId", "storageKey", "objectGeneration", "scanAttempts", "scanQueuedAt", "filename"`;
        for (const r of rows) failed.push(target(kind, r, now));
      }
      return failed;
    },
    pinGeneration: async (t, generation) => {
      const data = { objectGeneration: generation };
      if (t.kind === 'income_invoice') await client().incomeInvoice.updateMany({ where: { id: t.id, scanStatus: 'PENDING', objectGeneration: null, status: INCOME_LIVE }, data });
      else if (t.kind === 'thread_file') await client().supportMessageFile.updateMany({ where: { id: t.id, scanStatus: 'PENDING', objectGeneration: null }, data });
      else if (t.kind === 'attachment') await client().attachment.updateMany({ where: { id: t.id, scanStatus: 'PENDING', objectGeneration: null, deletedAt: null }, data });
      else await client().expenseReceipt.updateMany({ where: { id: t.id, scanStatus: 'PENDING', objectGeneration: null, deletedAt: null }, data });
    },
    applyVerdict: async (t, generation, v, at) => {
      const status = v.verdict === 'CLEAN' ? ('CLEAN' as const) : ('INFECTED' as const);
      const pinned = { scanStatus: 'PENDING' as const, OR: [{ objectGeneration: null }, { objectGeneration: generation }] };
      const data = { scanStatus: status, objectGeneration: generation, scanLeaseUntil: null, scannedAt: at, scanEngine: v.engine.slice(0, 80) };
      const { count } =
        t.kind === 'income_invoice'
          ? await client().incomeInvoice.updateMany({ where: { id: t.id, ...pinned, status: INCOME_LIVE }, data })
          : t.kind === 'thread_file'
            ? await client().supportMessageFile.updateMany({ where: { id: t.id, ...pinned, status: 'READY' }, data })
          : t.kind === 'attachment'
            ? await client().attachment.updateMany({ where: { id: t.id, ...pinned, deletedAt: null }, data })
            : await client().expenseReceipt.updateMany({ where: { id: t.id, ...pinned, deletedAt: null }, data });
      return count === 1;
    },
    markFailed: async (t) => {
      const where = { id: t.id, scanStatus: 'PENDING' as const };
      const data = { scanStatus: 'FAILED' as const, scanLeaseUntil: null };
      const { count } =
        t.kind === 'income_invoice'
          ? await client().incomeInvoice.updateMany({ where, data })
          : t.kind === 'thread_file'
            ? await client().supportMessageFile.updateMany({ where, data })
          : t.kind === 'attachment'
            ? await client().attachment.updateMany({ where, data })
            : await client().expenseReceipt.updateMany({ where, data });
      return count === 1;
    },
    rescan: async (kind, id, at) => {
      const data = { scanStatus: 'PENDING' as const, scanAttempts: 0, scanLeaseUntil: null, scanQueuedAt: at };
      const { count } =
        kind === 'income_invoice'
          ? await client().incomeInvoice.updateMany({ where: { id, scanStatus: 'FAILED', status: INCOME_LIVE }, data })
          : kind === 'thread_file'
            ? await client().supportMessageFile.updateMany({ where: { id, scanStatus: 'FAILED', status: 'READY' }, data })
          : kind === 'attachment'
            ? await client().attachment.updateMany({ where: { id, scanStatus: 'FAILED', deletedAt: null }, data })
            : await client().expenseReceipt.updateMany({ where: { id, scanStatus: 'FAILED', deletedAt: null }, data });
      return count === 1;
    },
    report: async (): Promise<ScanReport> => ({ attachments: await countsOf('attachment'), expenseReceipts: await countsOf('expense_receipt'), incomeInvoices: await countsOf('income_invoice') }),
  };
}

export { STATUSES as SCAN_STATUS_ORDER };
