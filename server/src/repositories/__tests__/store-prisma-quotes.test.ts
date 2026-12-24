import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { deriveStates } from '../../issuing/derive-states.js';
import type { LedgerStore } from '../ports.js';
import { MemoryLedgerStore } from '../memory.js';
import { PrismaLedgerStore } from '../prisma.js';
import { at, quoteWorld as world, unique } from './quote-store-world.js';

/**
 * MUT-1975 (ADR-627): quotes and their conversions on both stores, and on Postgres: the view's quote columns against
 * `quoteFacts`, two racing conversions, the insert-only triggers and the CHECKs.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
function describeQuoteStore(name: string, makeStore: () => Promise<LedgerStore>) {
  describe(`${name} LedgerStore quote conversions (MUT-1975)`, () => {
    it('writes one record per conversion; a share over what remains, a cancelled quote and a moved FULL are refused with nothing written', async () => {
      const store = await makeStore();
      const w = await world(store);
      const quote = await w.issued();
      const first = await w.issued({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(quote.id) });
      const rows = (await store.issuing.quoteRows(w.org.id, [quote.id])).get(quote.id)!;
      expect(rows.conversions).toEqual([expect.objectContaining({ documentId: first.id, quoteGrossMinor: 1_000_000n, coversMinor: 600_000n, issuedGrossMinor: 600_000n, mode: 'PERCENT', percentBasisPoints: 6000, outcome: 'AS_QUOTED', live: true })]);
      expect((await store.issuing.fromQuoteOf(w.org.id, [first.id])).get(first.id)).toMatchObject({ quoteNumber: quote.number });
      expect(await w.issue({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(quote.id) })).toEqual({ kind: 'quote_share_exceeds', remainingMinor: 400_000n });
      expect(await w.issue({ docType: 'PAYMENT_REQUEST', amount: 4_000, fromQuote: w.share(quote.id, { mode: 'FULL', percentBasisPoints: null }) })).toEqual({ kind: 'quote_refused', reason: 'QUOTE_CHANGED' });
      const rest = await w.issued({ docType: 'PAYMENT_REQUEST', amount: 4_000, fromQuote: w.share(quote.id, { mode: 'FULL', percentBasisPoints: null, expectedConvertedMinor: 600_000n }) });
      expect(rest.number).toBe(first.number + 1);
      expect(await w.issue({ docType: 'PAYMENT_REQUEST', amount: 1, fromQuote: w.share(quote.id, { mode: 'AMOUNT', percentBasisPoints: null, amountMinor: 100n }) })).toEqual({ kind: 'quote_refused', reason: 'QUOTE_FULLY_CONVERTED' });
      // Cancelling a request returns its share; cancelling the quote then closes what is left (N5).
      expect((await store.issuing.cancelPaymentRequest(w.org.id, first.id, { reason: null, requestKey: `cx-${unique()}`, userId: w.userId }, at(100))).kind).toBe('cancelled');
      expect((await store.issuing.cancelPaymentRequest(w.org.id, quote.id, { reason: null, requestKey: `cx-${unique()}`, userId: w.userId }, at(101))).kind).toBe('cancelled');
      expect(await w.issue({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(quote.id) })).toEqual({ kind: 'quote_refused', reason: 'QUOTE_CANCELLED' });
      const [derived] = await deriveStates(store, w.org.id, [quote], '2026-12-14');
      expect(derived!.quote).toMatchObject({ status: 'CANCELLED', convertedMinor: 400_000n, remainingMinor: 600_000n });
    });

    it('a fully converted quote is not cancelled (QUOTE_CONVERTED)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const quote = await w.issued();
      await w.issued({ docType: 'TAX_INVOICE', amount: 10_000, dueDate: '2026-12-14', fromQuote: w.share(quote.id, { mode: 'FULL', percentBasisPoints: null }) });
      expect((await store.issuing.cancelPaymentRequest(w.org.id, quote.id, { reason: null, requestKey: `cx-${unique()}`, userId: w.userId }, at(100))).kind).toBe('quote_converted');
    });
  });
}

describeQuoteStore('Memory', async () => new MemoryLedgerStore());

if (!url) {
  describe.skip('Prisma quotes (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const raw = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await store.disconnect();
    await raw.$disconnect();
  });
  describeQuoteStore('Prisma', async () => store);

  describe('Postgres: quotes (MUT-1975)', () => {
    it('the view’s quote columns equal quoteFacts, partly converted and converted included', async () => {
      const w = await world(store);
      const open = await w.issued();
      const partly = await w.issued();
      await w.issued({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(partly.id) });
      const converted = await w.issued();
      await w.issued({ docType: 'PAYMENT_REQUEST', amount: 10_000, fromQuote: w.share(converted.id, { mode: 'FULL', percentBasisPoints: null }) });
      for (const quote of [open, partly, converted]) {
        const [row] = await raw.$queryRaw<Array<{ validUntil: string; quoteCancelled: boolean; quoteConvertedMinor: bigint; settlement: string | null }>>`SELECT "validUntil", "quoteCancelled", "quoteConvertedMinor", "settlement" FROM "issued_document_states" WHERE "documentId" = ${quote.id}::uuid`;
        const [d] = await deriveStates(store, w.org.id, [quote], '2026-12-14');
        expect({ validUntil: row!.validUntil, cancelled: row!.quoteCancelled, converted: row!.quoteConvertedMinor, settlement: row!.settlement }).toEqual({ validUntil: d!.quote!.validUntil, cancelled: false, converted: d!.quote!.convertedMinor, settlement: null });
      }
      const page = await store.issuing.list(w.org.id, { status: { today: '2026-12-14', quoteState: 'partly' } }, { limit: 10, cursor: null });
      expect(page.items.map((d) => d.id)).toEqual([partly.id]);
      expect((await store.issuing.counts(w.org.id, { docType: 'QUOTE' }, { today: '2026-12-14', withNotSent: true })).quotes).toEqual({ open: 1, partly: 1, converted: 1, expired: 0, cancelled: 0 });
    });

    it('two racing 60% conversions: one is issued, one SHARE_EXCEEDS_REMAINING; two racing FULL: one QUOTE_FULLY_CONVERTED; no number or record wasted', async () => {
      const w = await world(store);
      const quote = await w.issued();
      const racers = await Promise.all([0, 1].map(() => w.issue({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(quote.id) })));
      expect(racers.map((r) => r.kind).sort()).toEqual(['issued', 'quote_share_exceeds']);
      const full = await w.issued();
      const fulls = await Promise.all([0, 1].map(() => w.issue({ docType: 'PAYMENT_REQUEST', amount: 10_000, fromQuote: w.share(full.id, { mode: 'FULL', percentBasisPoints: null }) })));
      expect(fulls.map((r) => r.kind).sort()).toEqual(['issued', 'quote_refused']);
      expect(fulls.find((r) => r.kind === 'quote_refused')).toEqual({ kind: 'quote_refused', reason: 'QUOTE_FULLY_CONVERTED' });
      expect(await raw.quoteConversion.count({ where: { organizationId: w.org.id } })).toBe(2);
      const numbers = (await raw.issuedDocument.findMany({ where: { organizationId: w.org.id, docType: 'PAYMENT_REQUEST' }, select: { number: true } })).map((d) => d.number).sort();
      expect(numbers).toEqual([1, 2]);
    });

    it('conversions and quotes are insert-only (FOR UPDATE allowed); the CHECKs hold', async () => {
      const w = await world(store);
      const quote = await w.issued();
      const doc = await w.issued({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(quote.id) });
      await expect(raw.$executeRaw`UPDATE "quote_conversions" SET "note" = 'x' WHERE "documentId" = ${doc.id}::uuid`).rejects.toThrow();
      await expect(raw.$executeRaw`DELETE FROM "quote_conversions" WHERE "documentId" = ${doc.id}::uuid`).rejects.toThrow();
      await expect(raw.$executeRaw`UPDATE "issued_documents" SET "validUntil" = '2027-02-01' WHERE "id" = ${quote.id}::uuid`).rejects.toThrow();
      await raw.$transaction(async (tx) => tx.$queryRaw`SELECT "id" FROM "issued_documents" WHERE "id" = ${quote.id}::uuid FOR UPDATE`);
      // validUntil only on a quote; AS_QUOTED exactly when not amended; percent only on PERCENT, 1–10000.
      await expect(raw.$executeRaw`INSERT INTO "issued_documents" ("id","organizationId","docType","number","documentDate","currency","subtotalMinor","discountMinor","netMinor","vatRateBasisPoints","vatMinor","grossMinor","pricesIncludeVat","issuer","customer","language","style","ink","coreVersion","createdByUserId","requestKey","validUntil")
        VALUES (gen_random_uuid(), ${w.org.id}::uuid, 'TAX_INVOICE', 999, '2026-12-14', 'ILS', 1, 0, 1, 0, 0, 1, false, '{}', '{}', 'he', 'PROFESSIONAL', 'BLACK', '1.0.0', ${w.userId}::uuid, ${`chk-${unique()}`}, '2027-01-01')`).rejects.toThrow(/valid_until_quote_only/);
      const insertConversion = (mode: string, bp: number | null, amended: boolean, outcome: string) => raw.$executeRaw`INSERT INTO "quote_conversions" ("id","organizationId","quoteId","documentId","currency","quoteNetMinor","quoteVatMinor","quoteGrossMinor","mode","percentBasisPoints","coversMinor","issuedGrossMinor","amended","outcome","createdByUserId","requestKey")
        VALUES (gen_random_uuid(), ${w.org.id}::uuid, ${quote.id}::uuid, gen_random_uuid(), 'ILS', 1, 0, 100, ${mode}, ${bp}, 10, 10, ${amended}, ${outcome}, ${w.userId}::uuid, ${`chk-${unique()}`})`;
      await expect(insertConversion('FULL', null, true, 'AS_QUOTED')).rejects.toThrow(/quote_conversions_outcome/);
      await expect(insertConversion('FULL', null, false, 'NEGOTIATED')).rejects.toThrow(/quote_conversions_outcome/);
      await expect(insertConversion('FULL', 5000, false, 'AS_QUOTED')).rejects.toThrow(/quote_conversions_percent/);
      await expect(insertConversion('PERCENT', 10001, false, 'AS_QUOTED')).rejects.toThrow(/quote_conversions_percent/);
      await expect(raw.$executeRaw`INSERT INTO "quote_conversions" ("id","organizationId","quoteId","documentId","currency","quoteNetMinor","quoteVatMinor","quoteGrossMinor","mode","coversMinor","issuedGrossMinor","amended","outcome","createdByUserId","requestKey")
        VALUES (gen_random_uuid(), ${w.org.id}::uuid, ${quote.id}::uuid, ${doc.id}::uuid, 'ILS', 1, 0, 100, 'FULL', 10, 10, false, 'AS_QUOTED', ${w.userId}::uuid, ${`chk-${unique()}`})`).rejects.toThrow(/documentId/);
    });
  });
}
