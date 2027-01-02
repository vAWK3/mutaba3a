import { unzipSync } from 'fflate';
import { expect } from 'vitest';
import { COUNTED } from '../../expenses/approval.js';
import { ISSUING_CORE_VERSION } from '../../issuing/version.js';
import { buildUniformFile } from '../../jurisdictions/il/uniform-file/__tests__/reference-export.js';
import { UNIFORM_FILE_HOUSE_PLACEHOLDER } from '../../jurisdictions/il/uniform-file/export.js';
import type { UniformFileExpense } from '../../jurisdictions/il/uniform-file/journal.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { creditedOriginalsOf } from '../../routes/issuing.js';

/**
 * MUT-875: the uniform file the way the route made it before it streamed: every document of the range and of the history
 * in memory, handed to the frozen in-memory builder. `expectStreamedFile` holds a response of the real route against it,
 * byte for byte, INI and BKMVDATA.
 */
const DAY_MS = 86_400_000;
const EARLIEST = '2000-01-01';
const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

async function expensesIn(store: LedgerStore, organizationId: string, range: { from?: string; to: string }): Promise<UniformFileExpense[]> {
  const out: UniformFileExpense[] = [];
  let cursor = null as Parameters<LedgerStore['expenses']['list']>[2]['cursor'];
  do {
    const page = await store.expenses.list(organizationId, { ...(range.from ? { from: range.from } : {}), to: range.to, ...COUNTED }, { limit: 500, cursor });
    for (const e of page.items) out.push({ id: e.id, occurredOn: e.occurredOn, amountMinor: e.amountMinor, currency: e.currency, title: e.title, vendor: e.vendor, categoryId: e.categoryId, netMinor: e.netMinor, vatMinor: e.vatMinor, createdAt: e.createdAt });
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export async function referenceFile(store: LedgerStore, organizationId: string, args: { range: { from: string; to: string }; producedAt: Date; primaryId: string; house?: { registrationNumber: string; houseVatId: string; houseName: string }; books: boolean }) {
  const { range } = args;
  const issuer = (await store.issuing.getIssuer(organizationId))!;
  const documents = await store.issuing.inRange(organizationId, range.from, range.to);
  let originals = await creditedOriginalsOf(store, organizationId, documents);
  let books = null;
  if (args.books) {
    const before = dayBefore(range.from);
    const hasHistory = range.from > EARLIEST;
    const [historyDocuments, expenses, historyExpenses, categories, refunds] = await Promise.all([
      hasHistory ? store.issuing.inRange(organizationId, EARLIEST, before) : [],
      expensesIn(store, organizationId, range),
      hasHistory ? expensesIn(store, organizationId, { to: before }) : [],
      store.expenseCategories.list(organizationId, { includeArchived: true }),
      store.refunds.list(organizationId, {}),
    ]);
    // MUT-1926: the history's credit notes name their tax invoices too, as the store's pages do.
    originals = await creditedOriginalsOf(store, organizationId, [...historyDocuments, ...documents]);
    const invoices = [...historyDocuments, ...documents].filter((d) => d.docType === 'TAX_INVOICE');
    const owedIds = [...new Set(invoices.flatMap((d) => (d.receivableId ? [d.receivableId] : [])))];
    const owed = new Map<string, { settled: boolean }>();
    for (let i = 0; i < owedIds.length; i += 500) {
      for (const r of await store.receivables.getByIds(organizationId, owedIds.slice(i, i + 500))) owed.set(r.id, { settled: r.paidMinor + r.creditedMinor >= r.grossMinor });
    }
    books = {
      expenses,
      categories: new Map(categories.map((c) => [c.id, c.name])),
      historyDocuments,
      historyExpenses,
      settled: new Set(invoices.filter((d) => !d.receivableId || owed.get(d.receivableId)?.settled === true).map((d) => d.id)),
      refunds: new Map(refunds.map((r) => [r.id, { amountMinor: r.amountMinor, currency: r.currency, method: r.method }])),
    };
  }
  const house = args.house ?? UNIFORM_FILE_HOUSE_PLACEHOLDER;
  return buildUniformFile({
    issuer,
    documents,
    originals,
    range,
    producedAt: args.producedAt,
    primaryId: args.primaryId,
    software: { ...house, name: 'MTB3A', version: ISSUING_CORE_VERSION },
    books,
  });
}

/** The route's zip, opened: INI.TXT, BKMVDATA.TXT and the folder. */
export function openUniformZip(zip: Uint8Array) {
  const entries = unzipSync(zip);
  const folder = Object.keys(entries).find((k) => k.endsWith('/INI.TXT'))!.replace(/\/INI\.TXT$/, '');
  return { folder, ini: entries[`${folder}/INI.TXT`]!, bkmv: unzipSync(entries[`${folder}/BKMVDATA.zip`]!)['BKMVDATA.TXT']!, entries };
}

/** A100 1103 (the primary id, 15 digits) from BKMVDATA.TXT: the record's code 4, number 9, VAT id 9, then it. */
export const primaryIdOf = (bkmv: Uint8Array) => Buffer.from(bkmv.subarray(0, 40)).toString('latin1').slice(22, 37);

/** The streamed response holds the same INI and BKMVDATA as the frozen in-memory builder over the same store. */
export async function expectStreamedFile(store: LedgerStore, organizationId: string, response: { zip: Uint8Array; range: { from: string; to: string }; producedAt: Date; house?: { registrationNumber: string; houseVatId: string; houseName: string }; books?: boolean }) {
  const streamed = openUniformZip(response.zip);
  const reference = await referenceFile(store, organizationId, { range: response.range, producedAt: response.producedAt, primaryId: primaryIdOf(streamed.bkmv), ...(response.house ? { house: response.house } : {}), books: response.books ?? true });
  expect(streamed.folder).toBe(reference.folder);
  expect(Buffer.from(streamed.ini).equals(Buffer.from(reference.ini))).toBe(true);
  expect(Buffer.from(streamed.bkmv).equals(Buffer.from(reference.bkmv))).toBe(true);
  return { reference, streamed };
}
