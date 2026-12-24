import { describe, expect, it } from 'vitest';
import { collectBytes } from '../../../../http/collect-bytes.js';
import { DocumentTooLargeError, type UniformFileInput } from '../export.js';
import { memoryUniformFileSource, prepareUniformFile, type UniformFileStreamBooks } from '../stream.js';
import { CUSTOMER_KEY, doc, line } from './books-fixtures.js';
import { goldenRange, type GoldenRange } from './golden-range.js';
import { buildUniformFile as reference } from './reference-export.js';

/**
 * MUT-875 (TD-323), acceptance: the streamed file is byte for byte the file the in-memory builder made. `reference-export.ts`
 * is that builder frozen as it was; what it is given changed once, on purpose (MUT-1926: the history's credit notes name
 * their originals); the route's own fixtures are held against it too (`uniform-file-fixture*.test.ts`).
 */

const issuer = (dealerType: 'COMPANY' | 'EXEMPT' = 'COMPANY') => ({ vatId: '515151515', legalName: 'סטודיו לדוגמה בע״מ', address: 'יפו 1', city: 'ירושלים', dealerType });
const software = { registrationNumber: '00000000', name: 'MTB3A', version: '1.0.0', houseVatId: '517108775', houseName: 'נאראבנד סטודיו בע"מ' };
const base = { producedAt: new Date('2026-12-13T16:30:00Z'), primaryId: '123456789012345', software };

interface Variant {
  books: boolean;
  pageSize: number;
  dealerType?: 'COMPANY' | 'EXEMPT';
  range?: { from: string; to: string };
}

async function bothWays(g: GoldenRange, variant: Variant) {
  const range = variant.range ?? g.range;
  const history = range.from > '2000-01-01';
  const common = { issuer: issuer(variant.dealerType), range, ...base };
  const old = reference({
    ...common,
    documents: g.documents,
    originals: g.originals,
    books: variant.books
      ? { expenses: g.expenses, categories: g.categories, historyDocuments: history ? g.historyDocuments : [], historyExpenses: history ? g.historyExpenses : [], settled: g.settled, refunds: g.refunds }
      : null,
  } satisfies UniformFileInput);
  const books: UniformFileStreamBooks | null = variant.books ? { expenses: g.expenses, categories: g.categories, historyExpenses: history ? g.historyExpenses : [], refunds: g.refunds } : null;
  const source = memoryUniformFileSource({ documents: g.documents, originals: g.originals, historyDocuments: history ? g.historyDocuments : [], settled: g.settled, pageSize: variant.pageSize });
  const streamed = await prepareUniformFile({ ...common, source, books });
  const chunks: Uint8Array[] = [];
  for await (const chunk of streamed.bkmv()) chunks.push(chunk);
  const bkmv = await collectBytes((async function* () { yield* chunks; })());
  return { old, streamed, bkmv, chunks };
}

function expectSame({ old, streamed, bkmv }: Awaited<ReturnType<typeof bothWays>>) {
  expect(Buffer.from(streamed.ini).equals(Buffer.from(old.ini))).toBe(true);
  expect(Buffer.from(bkmv).equals(Buffer.from(old.bkmv))).toBe(true);
  expect(streamed.folder).toBe(old.folder);
  expect(streamed.totalRecords).toBe(old.totalRecords);
  expect(streamed.recordCounts).toEqual(old.recordCounts);
  expect(streamed.byType).toEqual(old.byType);
  expect(streamed.trialBalance).toEqual(old.trialBalance);
}

describe('the streamed uniform file is the in-memory file', () => {
  const g = goldenRange(700);

  it('has every record type, a journal, history, foreign expenses and credit notes of open invoices (the generated range is a fair test)', async () => {
    const run = await bothWays(g, { books: true, pageSize: 500 });
    expect(run.old.recordCounts.map((c) => c.code)).toEqual(['A100', 'C100', 'D110', 'D120', 'B100', 'B110', 'M100', 'Z900']);
    expect(run.old.totalRecords).toBeGreaterThan(4_000);
    expect(run.old.trialBalance?.foreignExpenses).toBeGreaterThan(0);
    expect(run.old.byType.filter((t) => t.count > 0)).toHaveLength(5);
    expectSame(run);
  });

  it.each([1, 7, 64, 500, 10_000])('pages of %i documents', async (pageSize) => {
    expectSame(await bothWays(g, { books: true, pageSize }));
  });

  it('documents only (a closed profile’s archive: no journal)', async () => {
    const run = await bothWays(g, { books: false, pageSize: 33 });
    expect(run.old.recordCounts.map((c) => c.code)).not.toContain('B100');
    expectSame(run);
  });

  it('an exempt dealer (receipts post exempt income)', async () => {
    expectSame(await bothWays(g, { books: true, pageSize: 50, dealerType: 'EXEMPT' }));
  });

  it('a range from the first day (no history)', async () => {
    expectSame(await bothWays(g, { books: true, pageSize: 50, range: { from: '2000-01-01', to: '2026-12-31' } }));
  });

  it('a range with no documents', async () => {
    expectSame(await bothWays({ ...g, documents: [] }, { books: true, pageSize: 50 }));
  });

  it('a larger generated range, in pages of 500', async () => {
    expectSame(await bothWays(goldenRange(3_000), { books: true, pageSize: 500 }));
  }, 60_000);

  it('BKMVDATA comes in bounded chunks, not as one block', async () => {
    const { chunks, old } = await bothWays(g, { books: true, pageSize: 500 });
    expect(chunks.length).toBeGreaterThan(old.bkmv.length / (130 * 1024));
    expect(Math.max(...chunks.map((c) => c.length))).toBeLessThan(130 * 1024);
  });

  it('a document too wide for the file is named before any byte is written', async () => {
    const huge = doc('TAX_INVOICE', 9_999, { lines: [line('ענק', 1e12)] });
    const source = memoryUniformFileSource({ documents: [...g.documents, huge] });
    const err = await prepareUniformFile({ issuer: issuer(), range: g.range, ...base, source, books: null }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DocumentTooLargeError);
    expect(() => reference({ issuer: issuer(), range: g.range, ...base, documents: [...g.documents, huge], originals: new Map() })).toThrow('TAX_INVOICE 9999 has an amount too large');
    expect((err as Error).message).toBe('uniform file: TAX_INVOICE 9999 has an amount too large for the file');
  });
});

describe('opening balances of a credit note dated before the range (MUT-1926)', () => {
  const invoice = doc('TAX_INVOICE', 1, { documentDate: '2025-11-01' });
  const credit = doc('CREDIT_NOTE', 1, { documentDate: '2025-11-05', originalId: invoice.id, lines: [line('זיכוי', 100)] });
  const inRange = doc('TAX_INVOICE_RECEIPT', 1, { documentDate: '2026-03-05' });
  const openings = async (settled: Set<string>) => {
    const source = memoryUniformFileSource({ documents: [inRange], originals: new Map([[invoice.id, { docType: 'TAX_INVOICE', number: 1 }]]), historyDocuments: [invoice, credit], settled });
    const file = await prepareUniformFile({ issuer: issuer(), range: { from: '2026-01-01', to: '2026-12-31' }, ...base, source, books: { expenses: [], categories: new Map(), historyExpenses: [], refunds: new Map() } });
    const opening = (key: string) => file.trialBalance!.rows.find((r) => r.key === key)?.opening ?? 0n;
    return { retained: opening('RETAINED'), vat: opening('VATOUT'), customer: opening(CUSTOMER_KEY) };
  };

  it('posts nothing when its tax invoice is not settled: that invoice never posted income', async () => {
    expect(await openings(new Set())).toEqual({ retained: 0n, vat: 0n, customer: 0n });
  });

  it('takes its part off when the tax invoice is settled', async () => {
    expect(await openings(new Set([invoice.id]))).toEqual({ retained: -90_000n, vat: -16_200n, customer: 106_200n });
  });

  it('the generated history holds credit notes of both kinds', () => {
    const { historyDocuments, settled } = goldenRange(700);
    const notes = historyDocuments.filter((d) => d.docType === 'CREDIT_NOTE');
    expect(notes.some((d) => settled.has(d.originalId!))).toBe(true);
    expect(notes.some((d) => !settled.has(d.originalId!))).toBe(true);
  });
});
