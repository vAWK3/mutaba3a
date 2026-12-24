import { owedOf } from './receipt-invoice.js';
import type { IssuedDocumentRecord, LedgerStore } from '../repositories/ports.js';
import type { UniformFilePage, UniformFileSource } from '../jurisdictions/index.js';
import { DOC_TYPE_RANK, STATUTORY_DOC_TYPES, type IssuedDocType } from './types.js';

/**
 * MUT-875 (TD-323): the uniform file's documents, a page at a time from the store. Each page carries what the file needs
 * beside its documents: the tax invoices credit notes point to, and which tax invoices are settled (cash basis, journal.ts).
 *
 * Paging is per document type, keyset on number (file order) or on date and number (journal order), so no query holds more than
 * one page of one type. Journal order, which interleaves the types by date, is a merge of the types' own streams.
 */

/** No document predates this (the issuing core shipped in 2026; the uniform file's dates are 8 digits). */
export const EARLIEST_ISSUING_DATE = '2000-01-01';

export const UNIFORM_FILE_PAGE_SIZE = 500;
const OWED_CHUNK = 500;
const DAY_MS = 86_400_000;
const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

/** Type code order: the order BKMVDATA and the journal's ties run in. MUT-1975: the statutory types only (never a quote). */
const TYPES_BY_CODE: readonly IssuedDocType[] = [...STATUTORY_DOC_TYPES].sort((a, b) => DOC_TYPE_RANK[a] - DOC_TYPE_RANK[b]);

interface OriginalFacts {
  docType: IssuedDocType;
  number: number;
  documentDate: string;
  /** The Owed its settling is read from (`owedOf`): its own, or the request's a 305 bills. */
  owedId: string | null;
}

export function storeUniformFileSource(store: LedgerStore, organizationId: string, range: { from: string; to: string }, pageSize = UNIFORM_FILE_PAGE_SIZE): UniformFileSource {
  /** A credit note's original, asked of the store once whichever pass or page asks (a credit note's original is a tax invoice, a handful per file). */
  const originalFacts = new Map<string, OriginalFacts | null>();

  async function* typePages(docType: IssuedDocType, by: 'number' | 'date', from: string, to: string): AsyncGenerator<IssuedDocumentRecord[]> {
    let after: { documentDate: string; number: number } | null = null;
    for (;;) {
      const page: IssuedDocumentRecord[] = await store.issuing.inRangePage(organizationId, { from, to, docType, by, after, limit: pageSize });
      if (page.length === 0) return;
      yield page;
      if (page.length < pageSize) return;
      const last: IssuedDocumentRecord = page[page.length - 1]!;
      after = { documentDate: last.documentDate, number: last.number };
    }
  }

  async function factsOf(id: string, inPage: ReadonlyMap<string, IssuedDocumentRecord>): Promise<OriginalFacts | null> {
    const known = originalFacts.get(id);
    if (known !== undefined) return known;
    const doc = inPage.get(id) ?? (await store.issuing.getById(organizationId, id));
    const facts = doc ? { docType: doc.docType, number: doc.number, documentDate: doc.documentDate, owedId: owedOf(doc) } : null;
    originalFacts.set(id, facts);
    return facts;
  }

  async function assemble(documents: IssuedDocumentRecord[]): Promise<UniformFilePage> {
    const inPage = new Map(documents.map((d) => [d.id, d]));
    const originals = new Map<string, { docType: IssuedDocType; number: number }>();
    const candidates = new Map<string, string | null>();
    for (const id of new Set(documents.flatMap((d) => (d.docType === 'CREDIT_NOTE' && d.originalId ? [d.originalId] : [])))) {
      const facts = await factsOf(id, inPage);
      if (!facts) continue;
      originals.set(id, { docType: facts.docType, number: facts.number });
      // A tax invoice counts as settled only when the file holds it (the range or before it).
      if (facts.docType === 'TAX_INVOICE' && facts.documentDate >= EARLIEST_ISSUING_DATE && facts.documentDate <= range.to) candidates.set(id, facts.owedId);
    }
    // MUT-2168 (ADR-642): a 305 for a request's open amount posts its income once the request's Owed is settled.
    for (const d of documents) if (d.docType === 'TAX_INVOICE') candidates.set(d.id, owedOf(d));
    const owedIds = [...new Set([...candidates.values()].flatMap((r) => (r ? [r] : [])))];
    const settledOwed = new Set<string>();
    for (let i = 0; i < owedIds.length; i += OWED_CHUNK) {
      for (const r of await store.receivables.getByIds(organizationId, owedIds.slice(i, i + OWED_CHUNK))) if (r.paidMinor + r.creditedMinor >= r.grossMinor) settledOwed.add(r.id);
    }
    // An invoice with no Owed behind it was issued against money already received.
    const settled = new Set([...candidates].filter(([, receivableId]) => !receivableId || settledOwed.has(receivableId)).map(([id]) => id));
    return { documents, originals, settled };
  }

  async function* byCodeThenNumber(from: string, to: string): AsyncGenerator<UniformFilePage> {
    for (const docType of TYPES_BY_CODE) for await (const page of typePages(docType, 'number', from, to)) yield await assemble(page);
  }

  async function* byDateThenCode(): AsyncGenerator<UniformFilePage> {
    async function* flat(docType: IssuedDocType): AsyncGenerator<IssuedDocumentRecord> {
      for await (const page of typePages(docType, 'date', range.from, range.to)) yield* page;
    }
    const heads = TYPES_BY_CODE.map((docType) => ({ stream: flat(docType), current: null as IteratorResult<IssuedDocumentRecord> | null }));
    try {
      for (const head of heads) head.current = await head.stream.next();
      for (;;) {
        const batch: IssuedDocumentRecord[] = [];
        while (batch.length < pageSize) {
          let pick: (typeof heads)[number] | null = null;
          for (const head of heads) {
            if (!head.current || head.current.done) continue;
            const doc = head.current.value;
            const best = pick?.current && !pick.current.done ? pick.current.value : null;
            // Heads run in type code order: a tie on date goes to the earlier head, which `<` keeps.
            if (!best || doc.documentDate < best.documentDate) pick = head;
          }
          if (!pick?.current || pick.current.done) break;
          batch.push(pick.current.value);
          pick.current = await pick.stream.next();
        }
        if (batch.length === 0) return;
        yield await assemble(batch);
      }
    } finally {
      await Promise.all(heads.map((head) => head.stream.return(undefined)));
    }
  }

  return {
    fileOrder: () => byCodeThenNumber(range.from, range.to),
    journalOrder: byDateThenCode,
    history: () => (range.from > EARLIEST_ISSUING_DATE ? byCodeThenNumber(EARLIEST_ISSUING_DATE, dayBefore(range.from)) : emptyPages()),
  };
}

async function* emptyPages(): AsyncGenerator<UniformFilePage> {
  // Nothing before the first day the file can hold.
}
