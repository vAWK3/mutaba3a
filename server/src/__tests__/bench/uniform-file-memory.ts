/**
 * MUT-875 (TD-323): peak memory of the uniform file over a large generated range, in a scratch Postgres database.
 *
 *   MUTABA3A_SCRATCH_DATABASE_URL=postgresql://…/scratch SENTRY_ENABLED=false POSTHOG_ENABLED=false \
 *   node --expose-gc --max-old-space-size=8192 --import tsx src/__tests__/bench/uniform-file-memory.ts <seed|stream|memory> <documents>
 *
 *  - seed:   writes <documents> issued documents (about 1.7 lines each; a fifth of them in the year before the range, so the
 *            opening balances read a history) for one organization, straight into `issued_documents`.
 *  - stream: the route's path: `IL_STATUTORY_FILE.build` over `storeUniformFileSource`, the zip pulled chunk by chunk and dropped.
 *  - memory: what the route did before: `inRange` for the range and the history, then the in-memory builder.
 * Prints one JSON line: peak heapUsed and peak RSS (live data: sampled after a collection every 250 ms and at the phase ends), the time, the size.
 * Never run against a database that is not a scratch one.
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import { UNIFORM_FILE_HOUSE_PLACEHOLDER } from '../../jurisdictions/il/uniform-file/export.js';
import { buildUniformFile } from '../../jurisdictions/il/uniform-file/__tests__/reference-export.js';
import { IL_STATUTORY_FILE } from '../../jurisdictions/il/uniform-file/statutory-file.js';
import { storeUniformFileSource } from '../../issuing/uniform-file-source.js';
import { PrismaLedgerStore } from '../../repositories/prisma.js';
import { creditedOriginalsOf } from '../../routes/issuing.js';

const [mode, countArg] = process.argv.slice(2);
const url = process.env['MUTABA3A_SCRATCH_DATABASE_URL'] ?? '';
if (!/scratch/.test(url)) throw new Error('MUTABA3A_SCRATCH_DATABASE_URL must name a scratch database (its name contains "scratch")');
const count = Number(countArg);
/** One organization per size (issued documents cannot be deleted): seeding the same size twice is refused by the unique keys. */
const ORG = `00000875-0000-4000-8000-${String(process.env['ORG_TAG'] ?? count).padStart(12, '0')}`;
const USER = '00000875-0000-4000-8000-000000000002';
const RANGE = { from: '2026-01-01', to: '2026-12-31' };
const ISSUER = { legalName: 'סטודיו לדוגמה בע״מ', vatId: '515151515', dealerType: 'COMPANY', address: 'יפו 1', city: 'ירושלים', country: 'IL' } as never;
const TYPES = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'TAX_INVOICE', 'TAX_INVOICE'] as const;
const TEXTS = ['ייעוץ טכני', 'פיתוח אפליקציה', 'استشارة', 'Hosting', 'תחזוקה חודשית', 'Design sprint', 'רישיון', 'Support hours'];
const dayOf = (year: number, n: number) => new Date(Date.UTC(year, 0, 1 + (n % 360))).toISOString().slice(0, 10);
const BATCH = 2_000;

async function seed(prisma: PrismaClient): Promise<void> {
  const numbers: Record<string, number> = {};
  const invoices: string[] = [];
  const history = Math.floor(count / 5);
  for (let from = 0; from < count; from += BATCH) {
    const documents: Prisma.IssuedDocumentCreateManyInput[] = [];
    const lines: Prisma.IssuedDocumentLineCreateManyInput[] = [];
    for (let i = from; i < Math.min(from + BATCH, count); i++) {
      const isHistory = i < history;
      const year = isHistory ? 2025 : 2026;
      // A credit note now and then, of an earlier invoice.
      const credit = i % 60 === 59 && invoices.length > 0;
      const docType = credit ? 'CREDIT_NOTE' : TYPES[i % TYPES.length]!;
      numbers[docType] = (numbers[docType] ?? 0) + 1;
      const id = randomUUID();
      if (docType === 'TAX_INVOICE') invoices.push(id);
      const day = dayOf(year, Math.floor((isHistory ? i : i - history) * 360 / Math.max(1, isHistory ? history : count - history)));
      const lineCount = 1 + (i % 2) + (i % 5 === 0 ? 1 : 0);
      // Line nets are whole shekels, so each line's 18% is exact and the journal balances.
      const lineNet = BigInt((100 + (i % 90)) * 100);
      const lineVat = (lineNet * 18n) / 100n;
      const net = lineNet * BigInt(lineCount);
      const vat = lineVat * BigInt(lineCount);
      documents.push({
        id, organizationId: ORG, docType, number: numbers[docType]!, documentDate: day, issuedAt: new Date(`${day}T08:00:00Z`), currency: 'ILS',
        subtotalMinor: net, discountMinor: 0n, netMinor: net, vatRateBasisPoints: 1800, vatMinor: vat, grossMinor: net + vat, pricesIncludeVat: false,
        issuer: {}, customerId: i % 19 === 0 ? null : `c0${String(i % 400).padStart(3, '0')}000-0000-4000-8000-${String(i % 400).padStart(12, '0')}`,
        customer: i % 19 === 0 ? {} : { name: `לקוח ${i % 400} בע"מ`, taxId: String(514713288 + (i % 400)).padStart(9, '0'), address: `רחוב ${i % 400}` },
        language: 'he', style: 'classic', ink: 'BLACK', originalId: credit ? invoices[(i * 7) % invoices.length]! : null,
        ...(docType === 'RECEIPT' || docType === 'TAX_INVOICE_RECEIPT' ? { paymentDetails: { method: i % 3 ? 'BANK' : 'CASH', reference: null, receivedOn: day } } : {}),
        coreVersion: '1.0.0', createdByUserId: USER, requestKey: `seed-${i}`,
      });
      for (let n = 0; n < lineCount; n++) {
        lines.push({
          documentId: id, index: n + 1, organizationId: ORG, description: `${TEXTS[(i + n) % TEXTS.length]}${i % 11 === 0 ? ` ${i % 500}` : ''}`, kind: (i + n) % 4 === 0 ? 'GOODS' : 'SERVICE',
          quantityMilli: BigInt(1_000 + ((i + n) % 5) * 500), unitPriceMinor: lineNet, discountMinor: 0n, netMinor: lineNet, pricesIncludeVat: false, vatRateBasisPoints: 1800, vatMinor: lineVat,
        });
      }
    }
    await prisma.issuedDocument.createMany({ data: documents });
    await prisma.issuedDocumentLine.createMany({ data: lines });
  }
}

let peakHeap = 0;
let peakRss = 0;
/** Peak of what is live: a collection first (garbage not yet collected is not memory the file needs), so the sampling is every 250 ms, not per chunk. */
const sample = () => {
  global.gc?.();
  const m = process.memoryUsage();
  peakHeap = Math.max(peakHeap, m.heapUsed);
  peakRss = Math.max(peakRss, m.rss);
};

async function main(): Promise<void> {
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    if (mode === 'seed') {
      await seed(prisma);
      console.log(JSON.stringify({ seeded: count }));
      return;
    }
    const store = new PrismaLedgerStore(prisma);
    const timer = setInterval(sample, 250);
    global.gc?.();
    const baseline = process.memoryUsage().heapUsed;
    const started = Date.now();
    const now = new Date('2026-12-13T12:00:00Z');
    let bytes = 0;
    let records = 0;
    if (mode === 'stream') {
      const file = await IL_STATUTORY_FILE.build({
        house: UNIFORM_FILE_HOUSE_PLACEHOLDER, coreVersion: '1.0.0', issuer: ISSUER, source: storeUniformFileSource(store, ORG, RANGE), range: RANGE, now, lang: 'he',
        books: { expenses: [], categories: new Map(), historyExpenses: [], refunds: new Map() },
      });
      sample();
      records = file.totalRecords;
      for await (const chunk of file.zip()) bytes += chunk.length;
    } else if (mode === 'memory') {
      const documents = await store.issuing.inRange(ORG, RANGE.from, RANGE.to);
      const historyDocuments = await store.issuing.inRange(ORG, '2000-01-01', '2025-12-31');
      sample();
      const originals = await creditedOriginalsOf(store, ORG, documents);
      const settled = new Set([...historyDocuments, ...documents].filter((d) => d.docType === 'TAX_INVOICE').map((d) => d.id));
      const file = buildUniformFile({
        issuer: ISSUER, documents, originals, range: RANGE, producedAt: now, primaryId: '123456789012345',
        software: { ...UNIFORM_FILE_HOUSE_PLACEHOLDER, name: 'MTB3A', version: '1.0.0' },
        books: { expenses: [], categories: new Map(), historyDocuments, historyExpenses: [], settled, refunds: new Map() },
      });
      sample();
      bytes = file.bkmv.length;
      void [documents.length, historyDocuments.length];
      records = file.totalRecords;
    } else throw new Error(`unknown mode ${mode}`);
    clearInterval(timer);
    sample();
    console.log(JSON.stringify({ mode, documents: count, records, bytes, seconds: Math.round((Date.now() - started) / 100) / 10, baselineHeapMB: Math.round(baseline / 1048576), peakHeapMB: Math.round(peakHeap / 1048576), peakRssMB: Math.round(peakRss / 1048576) }));
  } finally {
    await prisma.$disconnect();
  }
}

await main();
