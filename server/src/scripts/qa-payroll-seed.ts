import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import type { AuditEventInput, LedgerStore } from '../repositories/ports.js';
import { payrollStorageKey } from '../payroll/files.js';
import { currentTemplate, itemsToCopy } from '../payroll/templates/index.js';

/**
 * MUT-1207: the QA seed for the phone's Employees flow (ios.profiles.employees), on the LOCAL dev database only.
 * `qa/scripts/qa-payroll-state.sh` (phone repo) makes the owner and their Business profile and then runs
 *
 *   DATABASE_URL=… npm run qa:payroll-seed -- --organization-id <uuid> --owner-id <uuid> [--attachments-dir <dir>]
 *
 * It leaves the profile with exactly two employees and nothing the flow added earlier:
 * - Samer Haddad (cook): ID card received, Form 101 confirmed, one clean payslip (2026-11), no upload link;
 * - Amal Haddad: bank letter received, nothing else.
 * Every file is a tiny PDF written where the local attachments driver (ATTACHMENTS_DRIVER=local) reads it, and its row
 * is READY and CLEAN (the phone shows "Checking file" until then). Any other live employee is deleted (the flow's own
 * additions), the upload links are revoked, and the seeded employees' files and payslips are made again, so a run always
 * starts from the same place. Idempotent.
 *
 * The local API this is recorded against needs, in its environment: `PAYROLL=true` (else every payroll route is 404),
 * `ATTACHMENTS_DRIVER=local` (files on disk, signed URLs back at the API) and `ATTACHMENT_SCAN=true` with `SCANNER_URL`
 * unset (src/index.ts then runs the dev fake scanner's sweep every 5 s). Without the scan, a document the phone uploads
 * stays PENDING and reads "Checking file" for ever; with it, CLEAN within about 5 s. The phone screen has no timer: it
 * shows Received once the employee is opened again. phone repo: qa/scripts/local-api.sh sets all three.
 */

export const SEED_EMPLOYEES = [
  { firstName: 'Samer', lastName: 'Haddad', position: 'Cook', startOn: '2026-11-01', received: ['il.id_card', 'il.form101'], confirmed: ['il.form101'], payslipMonth: '2026-11' as string | null },
  { firstName: 'Amal', lastName: 'Haddad', position: null, startOn: '2026-10-01', received: ['il.bank_letter'], confirmed: [] as string[], payslipMonth: null as string | null },
] as const;

/** A one-page PDF, enough for the share sheet and a viewer. */
export const SEED_PDF = Buffer.from(
  '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

export interface PayrollSeedOptions {
  organizationId: string;
  ownerUserId: string;
  at: Date;
  /** Writes a file's bytes where the local driver reads them. */
  put: (storageKey: string, bytes: Buffer) => Promise<void>;
  /** Marks the files' malware scan CLEAN (a raw write on Postgres; the memory store has none). */
  markClean?: (fileIds: string[]) => Promise<void>;
}

export interface PayrollSeedResult {
  employees: Array<{ id: string; name: string }>;
  deleted: number;
  payslips: number;
}

export async function seedPayroll(store: LedgerStore, options: PayrollSeedOptions): Promise<PayrollSeedResult> {
  const { organizationId, ownerUserId, at } = options;
  const audit = (action: string, entityType: string, entityId: string | null, metadata: Record<string, string>): AuditEventInput => ({
    organizationId, actorType: 'USER', actorId: ownerUserId, action, entityType, entityId, metadata: { ...metadata, as: 'owner' }, requestId: null,
  });
  const template = currentTemplate('IL')!;
  const none = { idNumberSealed: null, idNumberDigest: null, idNumberLast4: null };

  // A clean slate: every live employee goes (the flow's additions and the last seed), their links with them.
  let deleted = 0;
  for (const e of await store.payroll.listEmployees(organizationId)) {
    await store.payroll.revokeUploadLinks({ organizationId, employeeId: e.id, at, revokedAudit: audit('payroll.upload_link.revoked', 'employee', e.id, {}) });
    if (await store.payroll.deleteEmployee({ organizationId, employeeId: e.id, at, audit: [audit('payroll.employee.deleted', 'employee', e.id, {})] })) deleted += 1;
  }

  const fileIds: string[] = [];
  const employees: PayrollSeedResult['employees'] = [];
  let payslips = 0;
  for (const spec of SEED_EMPLOYEES) {
    const created = await store.payroll.createEmployee({
      organizationId, firstName: spec.firstName, lastName: spec.lastName, ...none, position: spec.position, startOn: spec.startOn, endOn: null, jurisdiction: template.jurisdiction,
      createdByUserId: ownerUserId, items: itemsToCopy(template, 'START'), at, audit: [audit('payroll.employee.created', 'employee', null, { templateVersion: String(template.version) })],
    });
    if (created.kind !== 'ok') throw new Error(`qa-payroll-seed: ${spec.firstName} not created (${created.kind})`);
    const employeeId = created.employee.id;
    employees.push({ id: employeeId, name: `${spec.firstName} ${spec.lastName}` });

    for (const itemKey of spec.received) {
      const id = crypto.randomUUID();
      const storageKey = payrollStorageKey(organizationId, id);
      await store.payroll.startFile({ id, organizationId, employeeId, kind: 'EMPLOYEE_DOCUMENT', filename: `${itemKey}.pdf`, mimeType: 'application/pdf', sizeBytes: SEED_PDF.length, storageKey, requestId: null, at });
      await options.put(storageKey, SEED_PDF);
      const done = await store.payroll.completeItemFile({ organizationId, employeeId, itemKey, fileId: id, generation: null, userId: ownerUserId, at, audit: [audit('payroll.document.uploaded', 'employee_document', id, { itemKey })] });
      if (done.kind !== 'ok') throw new Error(`qa-payroll-seed: ${itemKey} not filed (${done.kind})`);
      fileIds.push(id);
      if ((spec.confirmed as readonly string[]).includes(itemKey)) {
        const set = await store.payroll.setItemStatus({ organizationId, employeeId, itemKey, status: 'CONFIRMED', userId: ownerUserId, at, audit: [audit('payroll.document.confirmed', 'employee_document', id, { itemKey })] });
        if (set.kind !== 'ok') throw new Error(`qa-payroll-seed: ${itemKey} not confirmed (${set.kind})`);
      }
    }

    if (spec.payslipMonth) {
      const id = crypto.randomUUID();
      const storageKey = payrollStorageKey(organizationId, id);
      await store.payroll.startFile({ id, organizationId, employeeId, kind: 'PAYSLIP', filename: `payslip-${spec.payslipMonth}.pdf`, mimeType: 'application/pdf', sizeBytes: SEED_PDF.length, storageKey, requestId: null, at });
      await options.put(storageKey, SEED_PDF);
      const done = await store.payroll.completePayslip({
        organizationId, employeeId, month: spec.payslipMonth, fileId: id, generation: null, userId: ownerUserId, at,
        uploaded: audit('payroll.payslip.uploaded', 'payslip', id, { employeeId, month: spec.payslipMonth }), replaced: audit('payroll.payslip.replaced', 'payslip', id, { employeeId, month: spec.payslipMonth }),
      });
      if (done.kind !== 'ok') throw new Error(`qa-payroll-seed: payslip not filed (${done.kind})`);
      fileIds.push(id);
      payslips += 1;
    }
  }
  await options.markClean?.(fileIds);
  return { employees, deleted, payslips };
}

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

const isMain = process.argv[1]?.endsWith('qa-payroll-seed.ts') || process.argv[1]?.endsWith('qa-payroll-seed.js');
if (isMain) {
  const url = process.env.DATABASE_URL;
  const organizationId = arg('organization-id');
  const ownerUserId = arg('owner-id');
  if (!url || !organizationId || !ownerUserId) {
    console.error('usage: DATABASE_URL=… tsx src/scripts/qa-payroll-seed.ts --organization-id <uuid> --owner-id <uuid> [--attachments-dir <dir>]');
    process.exit(1);
  }
  const dir = resolve(arg('attachments-dir') ?? process.env.ATTACHMENTS_DIR ?? '.data/attachments');
  const db = new PrismaClient({ datasources: { db: { url } } });
  const store = PrismaLedgerStore.connect(url);
  try {
    // Local dev data only: the shell script checks the database name too, this is the second gate.
    const name = (await db.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`)[0]?.name ?? '';
    if (!/^mutaba3a_(dev|test)$/.test(name)) throw new Error(`qa-payroll-seed: connected to ${name}, not a local dev database`);
    const result = await seedPayroll(store, {
      organizationId, ownerUserId, at: new Date(),
      put: async (key, bytes) => {
        const path = resolve(dir, ...key.split('/'));
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, bytes);
      },
      markClean: async (ids) => {
        for (const id of ids) await db.$executeRaw`UPDATE attachments SET "scanStatus" = 'CLEAN', "scannedAt" = now() WHERE id = ${id}::uuid`;
      },
    });
    console.log(`qa-payroll-seed: ${result.employees.map((e) => e.name).join(', ')}; ${result.payslips} payslip(s); ${result.deleted} earlier employee(s) removed`);
  } finally {
    await store.disconnect();
    await db.$disconnect();
  }
}
