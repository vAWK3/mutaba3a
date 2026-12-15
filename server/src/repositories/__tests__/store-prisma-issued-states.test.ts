import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { deriveStates } from '../../issuing/derive-states.js';
import { PrismaLedgerStore } from '../prisma.js';
import { seedStatusFixtures } from './store-contract-issued-states.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

interface ViewRow {
  documentId: string;
  settlement: string | null;
  settledMinor: bigint | null;
  outstandingMinor: bigint | null;
  dueDate: string | null;
  deliveryState: string;
  deliveryAt: Date | null;
  deliveryChannel: string | null;
  deliveryTo: string | null;
  emailState: string | null;
  sendCount: number;
  validUntil: string | null;
  quoteCancelled: boolean | null;
}

if (!url) {
  describe.skip('Prisma issued_document_states view (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const raw = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await store.disconnect();
    await raw.$disconnect();
  });

  /**
   * MUT-1641 (M2): the view is a second runtime of one rule. It must say exactly what `deriveStates` (the pure
   * `stateOf` / `deliveryOf` over the same rows every document read uses) says, for every document of the fixture set.
   */
  describe('Prisma issued_document_states view: parity with stateOf / deliveryOf (MUT-1641)', () => {
    it('every column of every fixture equals the pure derivation, on both sides of a due date', async () => {
      const { org, docs } = await seedStatusFixtures(store);
      const records = await Promise.all(Object.values(docs).map(async (f) => (await store.issuing.getById(org.id, f.id))!));
      const rows = await raw.$queryRaw<ViewRow[]>`SELECT * FROM "issued_document_states" WHERE "organizationId" = ${org.id}::uuid`;
      const byId = new Map(rows.map((r) => [r.documentId, r]));
      expect(rows).toHaveLength(records.length);
      for (const today of ['2026-12-09', '2026-12-10']) {
        for (const d of await deriveStates(store, org.id, records, today)) {
          const row = byId.get(d.document.id)!;
          const label = `${d.document.docType} ${d.document.number}`;
          expect(
            {
              settlement: row.settlement,
              settledMinor: row.settledMinor,
              outstandingMinor: row.outstandingMinor,
              dueDate: row.dueDate,
              overdue: (row.settlement === 'OPEN' || row.settlement === 'PARTLY_PAID') && row.dueDate !== null && row.dueDate < today,
              delivery: { state: row.deliveryState, at: row.deliveryAt, channel: row.deliveryChannel, to: row.deliveryTo, emailState: row.emailState },
              sendCount: row.sendCount,
            },
            label,
          ).toEqual({ settlement: d.state.settlement, settledMinor: d.state.settledMinor, outstandingMinor: d.state.outstandingMinor, dueDate: d.state.dueDate, overdue: d.state.overdue, delivery: d.delivery, sendCount: d.sendCount });
        }
      }
      // MUT-1975: a quote's columns, read the way the list's SQL reads them (quoteStatusSql), equal `quoteFacts`.
      for (const today of ['2026-12-09', '2026-12-10']) {
        for (const d of await deriveStates(store, org.id, records, today)) {
          const row = byId.get(d.document.id)!;
          const sqlStatus = row.validUntil === null ? null : row.quoteCancelled ? 'CANCELLED' : row.validUntil < today ? 'EXPIRED' : 'OPEN';
          expect({ validUntil: row.validUntil, status: sqlStatus }, `${d.document.docType} ${d.document.number} ${today}`).toEqual({ validUntil: d.quote?.validUntil ?? null, status: d.quote?.status ?? null });
        }
      }
      // And the hand-written expectations the contract holds both stores to.
      for (const f of Object.values(docs)) expect({ settlement: byId.get(f.id)!.settlement, delivery: byId.get(f.id)!.deliveryState, sendCount: byId.get(f.id)!.sendCount }).toEqual({ settlement: f.settlement, delivery: f.delivery, sendCount: f.sendCount });
    });

    it('a profile of 5,000 documents: counts and a filtered page use the indexes and stay under 300 ms (MUT-1638 threshold)', async () => {
      const org = await store.organizations.create({ name: 'Big', slug: `big-${crypto.randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      await raw.$executeRaw`INSERT INTO "issued_documents" ("id","organizationId","docType","number","documentDate","issuedAt","currency","subtotalMinor","discountMinor","netMinor","vatRateBasisPoints","vatMinor","grossMinor","pricesIncludeVat","issuer","customer","language","style","ink","coreVersion","createdByUserId","requestKey")
        SELECT gen_random_uuid(), ${org.id}::uuid, CASE WHEN n % 5 = 0 THEN 'RECEIPT'::"IssuedDocType" ELSE 'TAX_INVOICE'::"IssuedDocType" END, n, '2026-11-22', now() - (n || ' minutes')::interval, 'ILS', 100, 0, 100, 0, 0, 100, false, '{}', '{}', 'he', 'PROFESSIONAL', 'BLACK', '1.0.0', ${org.id}::uuid, 'perf-' || n
        FROM generate_series(1, 5000) AS n`;
      await raw.$executeRaw`INSERT INTO "issued_document_copies" ("documentId","copyIndex","organizationId","producedByUserId","channel","recipient")
        SELECT d."id", 0, d."organizationId", d."organizationId", CASE WHEN d."number" % 3 = 0 THEN 'SEND' ELSE 'DOWNLOAD' END, CASE WHEN d."number" % 3 = 0 THEN 'a@b.co' END
        FROM "issued_documents" d WHERE d."organizationId" = ${org.id}::uuid`;
      // The whole database, not three tables: the view also reads receivables and payments, and on a database nobody has analyzed yet
      // (a fresh one) their default estimates push the planner off the index.
      await raw.$executeRawUnsafe('ANALYZE');

      // The plan from EXPLAIN (per-node timing would inflate a nested loop many times); the time from the query itself,
      // warmed once, the fastest of three (a shared, busy machine).
      const measured = async (sql: string) => {
        const [result] = await raw.$queryRawUnsafe<Array<{ 'QUERY PLAN': Array<{ Plan: unknown }> }>>(`EXPLAIN (FORMAT JSON) ${sql}`);
        await raw.$queryRawUnsafe(sql);
        const runs: number[] = [];
        for (let i = 0; i < 3; i += 1) {
          const started = performance.now();
          await raw.$queryRawUnsafe(sql);
          runs.push(performance.now() - started);
        }
        return { ms: Math.min(...runs), plan: JSON.stringify(result!['QUERY PLAN'][0]!.Plan) };
      };
      const counts = await measured(`SELECT COUNT(*) FILTER (WHERE s."settlement" IN ('OPEN','PARTLY_PAID'))::int AS "unpaid", COUNT(*) FILTER (WHERE s."deliveryState" = 'NOT_SENT')::int AS "notSent" FROM "issued_document_states" s WHERE s."organizationId" = '${org.id}'`);
      const page = await measured(`SELECT s."documentId" FROM "issued_document_states" s WHERE s."organizationId" = '${org.id}' AND s."settlement" IN ('OPEN','PARTLY_PAID') AND s."deliveryState" = 'NOT_SENT' ORDER BY s."issuedAt" DESC, s."documentId" DESC LIMIT 51`);
      for (const q of [counts, page]) {
        // A plan node's scalar fields come before its child plans, so no brace sits between its type and its relation.
        expect(q.plan).not.toMatch(/"Node Type":"Seq Scan"[^{}]*"Relation Name":"issued_document_copies"/);
        expect(q.ms).toBeLessThan(300);
      }
      // Whether the planner picks the paging index on 5,000 rows is its cost call (a sort of 5,000 rows is as fast), and it moves
      // with the database's statistics. What the test owns is that the index can serve the page: with sorts and sequential scans
      // off, the cheapest plan left must be that index.
      const forced = await raw.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off');
        await tx.$executeRawUnsafe('SET LOCAL enable_sort = off');
        const [explained] = await tx.$queryRawUnsafe<Array<{ 'QUERY PLAN': Array<{ Plan: unknown }> }>>(`EXPLAIN (FORMAT JSON) SELECT s."documentId" FROM "issued_document_states" s WHERE s."organizationId" = '${org.id}' AND s."settlement" IN ('OPEN','PARTLY_PAID') AND s."deliveryState" = 'NOT_SENT' ORDER BY s."issuedAt" DESC, s."documentId" DESC LIMIT 51`);
        return JSON.stringify(explained!['QUERY PLAN'][0]!.Plan);
      });
      expect(forced).toContain('issued_documents_organizationId_issuedAt_id_idx');
    });
  });
}
