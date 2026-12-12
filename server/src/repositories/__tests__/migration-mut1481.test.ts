import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertCustomerRow, insertFirmRow } from './fixtures/raw-rows.js';

/**
 * MUT-1481 (ADR-532): the payment-lines migration on live data. Issued documents are INSERT-only and their money is
 * final, so the backfill may only add rows to the new table: every existing document, payment and cheque row stays
 * exactly as it was (a fingerprint of every column), every document with `paymentDetails` gets exactly one line for its
 * gross, and running the backfill again writes nothing (idempotent). Runs on a scratch database built from the
 * migrations before it, with the old rows written as raw SQL.
 */
vi.setConfig({ testTimeout: 180_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const OTHER = '20261212160000_mut1481_payment_method_other';
const LINES = '20261212160100_mut1481_payment_lines';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');
/** The backfill statement exactly as the migration runs it. */
const backfill = () => {
  const sql = sqlOf(LINES);
  return sql.slice(sql.indexOf('-- BACKFILL BEGIN'), sql.indexOf('-- BACKFILL END'));
};

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}
const refused = (dbUrl: string, sql: string): string => {
  try {
    execute(dbUrl, sql);
  } catch (error) {
    return String((error as { stderr?: Buffer }).stderr ?? error);
  }
  return '';
};

if (!url) {
  describe.skip('MUT-1481 payment lines migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const admin = new PrismaClient({ datasources: { db: { url } } });
  const created: string[] = [];
  const clients: PrismaClient[] = [];

  afterAll(async () => {
    await Promise.all(clients.map((c) => c.$disconnect()));
    for (const name of created) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
  });

  /** A scratch database just before MUT-1481, with one document of every type and every payment shape. */
  async function scratchBefore() {
    const name = `mut1481_migtest_${process.pid}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    created.push(name);
    const u = new URL(url!);
    u.pathname = `/${name}`;
    const dbUrl = u.toString();
    const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    clients.push(db);
    const dirs = migrationDirs();
    expect(dirs).toContain(OTHER);
    execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(OTHER))));
    const firm = await insertFirmRow(db, 'Studio');
    const customer = await insertCustomerRow(db, firm.id);
    const userId = randomUUID();
    // A cheque Received and its cheque, for the CHEQUE receipt.
    const paymentId = randomUUID();
    await db.$executeRawUnsafe(
      `INSERT INTO payments (id, "organizationId", "customerId", number, currency, "amountMinor", "receivedOn", method, "createdByUserId", origin, "createdAt", "updatedAt") VALUES ('${paymentId}', '${firm.id}', '${customer.id}', 'PAY-2026-0001', 'ILS', 50000, '2026-11-02', 'CHEQUE', NULL, 'ISSUED_DOCUMENT', now(), now())`,
    );
    const chequeId = randomUUID();
    await db.$executeRawUnsafe(
      `INSERT INTO cheques (id, "organizationId", direction, "paymentId", number, "bankCode", branch, account, "amountMinor", currency, "maturityOn", "handedOn", state, "stateOn", "createdAt", "updatedAt") VALUES ('${chequeId}', '${firm.id}', 'RECEIVED', '${paymentId}', '123', '12', '600', '987654', 50000, 'ILS', '2026-12-20', '2026-11-02', 'IN_HAND', '2026-11-02', now(), now())`,
    );
    let number = 0;
    const doc = (docType: string, gross: number, paymentDetails: string | null, payment: string | null = null) =>
      db.$executeRawUnsafe(
        `INSERT INTO issued_documents (id, "organizationId", "docType", number, "documentDate", "issuedAt", currency, "subtotalMinor", "discountMinor", "netMinor", "vatRateBasisPoints", "vatMinor", "grossMinor", "pricesIncludeVat", issuer, customer, language, style, ink, "paymentDetails", "paymentId", "coreVersion", "createdByUserId", "requestKey")
         VALUES ('${randomUUID()}', '${firm.id}', '${docType}', ${++number}, '2026-11-02', now(), 'ILS', ${gross}, 0, ${gross}, 0, 0, ${gross}, false, '{"vatId":"515151512"}', '{"name":"Client"}', 'he', 'PROFESSIONAL', 'BLACK', ${paymentDetails === null ? 'NULL' : `'${paymentDetails}'`}, ${payment ? `'${payment}'` : 'NULL'}, '1.0.0', '${userId}', 'k-${number}')`,
      );
    await doc('TAX_INVOICE', 11800, null);
    await doc('TAX_INVOICE_RECEIPT', 11800, '{"method":"BANK","reference":"TRX-1","receivedOn":"2026-11-02"}');
    await doc('RECEIPT', 50000, '{"method":"CHEQUE","reference":null,"receivedOn":"2026-11-02","cheque":{"number":"123","bankCode":"12","branch":"600","account":"987654","maturityOn":"2026-12-20"}}', paymentId);
    await doc('RECEIPT', 2500, '{"method":"CASH","reference":"","receivedOn":"2026-11-01"}');
    await doc('CREDIT_NOTE', 1000, null);
    // A JSON null (not SQL NULL) is not a payment.
    await doc('PAYMENT_REQUEST', 5000, 'null');
    return { dbUrl, db, chequeId, paymentId };
  }

  const fingerprint = (db: PrismaClient, table: string) =>
    db.$queryRawUnsafe<Array<{ id: string; h: string }>>(`SELECT id::text AS id, md5(to_jsonb(t)::text) AS h FROM ${table} t ORDER BY 1`);

  describe('MUT-1481 payment lines migration', () => {
    it('backfills exactly one line per document with paymentDetails, for its gross; changes no existing row; is idempotent', async () => {
      const { dbUrl, db, chequeId, paymentId } = await scratchBefore();
      const before = { docs: await fingerprint(db, 'issued_documents'), payments: await fingerprint(db, 'payments'), cheques: await fingerprint(db, 'cheques') };
      // The release note's dry-run count, before the migration.
      const [{ n: expected }] = await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM issued_documents WHERE jsonb_typeof("paymentDetails") = 'object'`);
      expect(expected).toBe(3);

      execute(dbUrl, `BEGIN;\n${sqlOf(OTHER)}\n;\nCOMMIT;\nBEGIN;\n${sqlOf(LINES)}\n;\nCOMMIT;`);

      // Not one existing row moved: documents (their totals included), payments, cheques.
      expect(await fingerprint(db, 'issued_documents')).toEqual(before.docs);
      expect(await fingerprint(db, 'payments')).toEqual(before.payments);
      expect(await fingerprint(db, 'cheques')).toEqual(before.cheques);

      const lines = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT d."docType", l.index, l.method::text AS method, l."amountMinor" = d."grossMinor" AS "isGross", l."receivedOn", l.reference, l."paymentId"::text AS "paymentId", l."chequeId"::text AS "chequeId", l."chequeNumber", l."chequeMaturityOn", l."tenderedMinor"
         FROM issued_document_payment_lines l JOIN issued_documents d ON d.id = l."documentId" ORDER BY d.number`,
      );
      expect(lines).toEqual([
        { docType: 'TAX_INVOICE_RECEIPT', index: 0, method: 'BANK', isGross: true, receivedOn: '2026-11-02', reference: 'TRX-1', paymentId: null, chequeId: null, chequeNumber: null, chequeMaturityOn: null, tenderedMinor: null },
        { docType: 'RECEIPT', index: 0, method: 'CHEQUE', isGross: true, receivedOn: '2026-11-02', reference: null, paymentId, chequeId, chequeNumber: '123', chequeMaturityOn: '2026-12-20', tenderedMinor: null },
        { docType: 'RECEIPT', index: 0, method: 'CASH', isGross: true, receivedOn: '2026-11-01', reference: null, paymentId: null, chequeId: null, chequeNumber: null, chequeMaturityOn: null, tenderedMinor: null },
      ]);
      // The counts match (AC10), and every document's lines add up to its gross.
      const check = `SELECT (SELECT count(*)::int FROM issued_documents WHERE jsonb_typeof("paymentDetails") = 'object') AS docs,
                            (SELECT count(*)::int FROM issued_document_payment_lines WHERE index = 0) AS lines,
                            (SELECT count(*)::int FROM issued_documents d WHERE jsonb_typeof(d."paymentDetails") = 'object'
                               AND d."grossMinor" <> (SELECT coalesce(sum(l."amountMinor"), 0) FROM issued_document_payment_lines l WHERE l."documentId" = d.id)) AS mismatched`;
      expect(await db.$queryRawUnsafe(check)).toEqual([{ docs: expected, lines: expected, mismatched: 0 }]);

      // Again: nothing more is written.
      execute(dbUrl, `BEGIN;\n${backfill()}\n;\nCOMMIT;`);
      expect(await db.$queryRawUnsafe(check)).toEqual([{ docs: expected, lines: expected, mismatched: 0 }]);
      expect(await fingerprint(db, 'issued_documents')).toEqual(before.docs);
    });

    it('the new rows are INSERT-only like the documents; the retention bypass still removes them', async () => {
      const { dbUrl, db } = await scratchBefore();
      execute(dbUrl, `BEGIN;\n${sqlOf(OTHER)}\n;\nCOMMIT;\nBEGIN;\n${sqlOf(LINES)}\n;\nCOMMIT;`);
      expect(refused(dbUrl, `UPDATE issued_document_payment_lines SET reference = 'x'`)).toMatch(/issued documents are immutable/);
      expect(refused(dbUrl, `DELETE FROM issued_document_payment_lines`)).toMatch(/issued documents are immutable/);
      expect(refused(dbUrl, `TRUNCATE issued_document_payment_lines`)).toMatch(/issued documents are immutable/);
      execute(dbUrl, `BEGIN;\nSET LOCAL mutaba3a.issuing_bypass = 'on';\nDELETE FROM issued_document_payment_lines;\nCOMMIT;`);
      expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM issued_document_payment_lines`)).toEqual([{ n: 0 }]);
    });
  });
}
