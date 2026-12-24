import { Prisma, PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { parseDocumentSearch } from '../../accountants/document-search.js';
import { foldText } from '../../text/search-fold.js';
import { foldSql, PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreDocumentSearchContract, FOLD_VECTORS, searchDocument, searchProfile } from './store-contract-document-search.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore documents search contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeLedgerStoreDocumentSearchContract('Prisma', async () => store);

  describe('the search in Postgres (MUT-1837)', () => {
    const client = new PrismaClient({ datasources: { db: { url } }, log: [{ emit: 'event', level: 'query' }] });
    afterAll(() => client.$disconnect());

    it('foldSql folds as foldText does, on the shared vectors', async () => {
      const inputs = [...FOLD_VECTORS.text.map((v) => v.in), 'ÀÉ\u00a0 x', '\ufeffa\u2028b', 'ГОРОД', '´x`'];
      for (const text of inputs) {
        const [row] = await client.$queryRaw<Array<{ folded: string }>>`SELECT ${foldSql(Prisma.sql`${text}::text`)} AS "folded"`;
        expect({ text, folded: row!.folded }).toEqual({ text, folded: foldText(text) });
      }
    });

    it('reads each profile on the date index, never the whole table', async () => {
      const p = await searchProfile(store);
      await searchDocument(store, p);
      const queries: Array<{ query: string; params: string }> = [];
      client.$on('query', (e) => queries.push(e));
      await new PrismaLedgerStore(client).issuing.searchAcross([p.organizationId], parseDocumentSearch('Acme')!, 8);
      const sql = queries.find((q) => q.query.includes('LATERAL'))!;
      const params = JSON.parse(sql.params.replace(/[\u0000-\u001f]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)) as unknown[];
      const literal = (v: unknown): string => (Array.isArray(v) ? `ARRAY[${v.map(literal).join(',')}]` : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
      const inlined = sql.query.replace(/\$(\d+)/g, (_, n: string) => literal(params[Number(n) - 1]));
      const plan = await client.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off');
        await tx.$executeRawUnsafe('SET LOCAL enable_sort = off');
        return (await tx.$queryRawUnsafe<Array<Record<string, string>>>(`EXPLAIN ${inlined}`)).map((r) => r['QUERY PLAN']).join('\n');
      });
      expect(plan).toContain('issued_documents_organizationId_documentDate_issuedAt_id_idx');
      expect(plan).not.toContain('Seq Scan on issued_documents');
    });
  });
}
