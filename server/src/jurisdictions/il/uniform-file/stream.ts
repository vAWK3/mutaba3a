import { STATUTORY_DOC_TYPES, type IssuedDocType } from '../../../issuing/types.js';
import { ilStatutoryCode as statutoryCode } from '../documents.js';
import { RETAINED, type BookAccount } from './accounts.js';
import {
  accountRows, BooksTooLargeError, byCodeThenNumber, CatalogBuilder, crlf, customerAccountOf, customerKey, DocumentTooLargeError, folderOf, inShekels, iniRecords, isLaterDocument, israelTime,
  signedOf, writeAccountRow, writeCatalogItem, writeClosing, writeDocument, writeJournalEntry, writeOpening,
  type CustomerAccount, type RecordSink, type UniformFileDocument, type UniformFileInput, type UniformFileTypeTotal, type TrialBalance,
} from './export.js';
import { encodeLine, FieldOverflowError } from './format.js';
import { buildJournal, type Journal, type JournalEntry, type JournalRefund, type UniformFileExpense } from './journal.js';
import { renderRecord, type FieldValue, type RecordCode } from './layout.js';

/**
 * MUT-875 (TD-323): the uniform file as a stream. export.ts's `buildUniformFile` holds every document with its lines in
 * memory; this reads them a page at a time and writes BKMVDATA to the caller chunk by chunk, so what is held at once is one
 * page (and, per file, what is small: the item catalog, one line per customer, the accounts, and the range's expenses).
 *
 * Two passes over the source, and the file is byte for byte the one `buildUniformFile` makes (`__tests__/stream.golden.test.ts`):
 *  1. `prepareUniformFile` reads the documents in file order, writes every record to a counting sink (so a field too wide
 *     for the file fails here, before any byte of the download) and gathers what INI.TXT, the report and the trailing B110
 *     and M100 records need: the counts per record type, the totals per document type, the catalog, the account balances.
 *  2. `bkmv()` reads the documents again and writes the real records: A100, the documents (C100, D110, D120), the journal
 *     (B100; documents again, this time by date, merged with the expenses), B110, M100, Z900.
 * The journal's entries are made a page at a time from the page's own documents: an entry reads only its document, the
 * credit note's original and whether the original is settled, which the source supplies with the page.
 */

/** A page of documents and what the file needs beside them. */
export interface UniformFilePage {
  documents: readonly UniformFileDocument[];
  /** A credit note's tax invoice (it may be dated before the range, or on another page): id → type and number. */
  originals: ReadonlyMap<string, { docType: IssuedDocType; number: number }>;
  /** The tax invoices (ids) among the page's documents and the originals of its credit notes whose Owed is settled. */
  settled: { has(id: string): boolean };
}

export interface UniformFileSource {
  /** The range's documents by type code then number (BKMVDATA's order). */
  fileOrder(): AsyncIterable<UniformFilePage>;
  /** The range's documents by date, then type code, then number (the journal's order). */
  journalOrder(): AsyncIterable<UniformFilePage>;
  /** The documents dated before the range (opening balances), by type code then number; none when the range starts at the beginning. */
  history(): AsyncIterable<UniformFilePage>;
}

/** What the journal needs beyond the documents (the range's and the history's expenses are small: held whole). */
export interface UniformFileStreamBooks {
  expenses: readonly UniformFileExpense[];
  /** Category id → name. */
  categories: ReadonlyMap<string, string>;
  historyExpenses: readonly UniformFileExpense[];
  refunds: ReadonlyMap<string, JournalRefund>;
}

/**
 * MUT-1289 (ADR-564 d11): the profile's own books, stored: the journal as it was posted, on an accrual basis, in place of the
 * one derived from the records. What is in it is decided by the ledger (general-ledger/reader.ts); this only writes it.
 */
export interface UniformFileLedger {
  /** The range's entries in pages, by date then number; read twice, the same both times. */
  entries(): AsyncIterable<readonly JournalEntry[]>;
  /** Every account an entry or an opening balance names, except the customers' own. */
  accounts: ReadonlyMap<string, BookAccount>;
  /** By account key, debits less credits, before the range. */
  opening: ReadonlyMap<string, bigint>;
  /** Customer key → name: a customer with no document in the range has it from here. */
  customers: ReadonlyMap<string, CustomerAccount>;
}

export interface UniformFileStreamInput extends Pick<UniformFileInput, 'issuer' | 'range' | 'producedAt' | 'primaryId' | 'software'> {
  source: UniformFileSource;
  /** Set = the bookkeeping module (B100); absent = documents only. */
  books?: UniformFileStreamBooks | null | undefined;
  /** Set = the bookkeeping module from the stored books; `books` is then not read. */
  ledger?: UniformFileLedger | null | undefined;
}

export interface PreparedUniformFile {
  /** `OPENFRMT/<first 8 VAT digits>.<YY>/<MMDDhhmm>` (spec §2.2). */
  folder: string;
  /** How many documents the range holds. */
  documents: number;
  /** Every BKMVDATA record, A100 and Z900 included. */
  totalRecords: number;
  recordCounts: { code: RecordCode; count: number }[];
  byType: UniformFileTypeTotal[];
  trialBalance?: TrialBalance;
  ini: Uint8Array;
  /** BKMVDATA.TXT in chunks; reads the documents again. Call once. */
  bkmv(): AsyncGenerator<Uint8Array, void, undefined>;
}

/** A record sink that writes nothing: it renders (so a too-wide field throws) and counts. */
class CountingSink implements RecordSink {
  readonly counts = new Map<RecordCode, number>();
  /** The first record that cannot be written in ISO-8859-8; thrown after the whole file was checked (as `crlf` does in the in-memory build). */
  encodeError: unknown = null;
  #written = 0;

  get written(): number {
    return this.#written;
  }

  add(code: RecordCode, values: Record<number, FieldValue>, numberField: number): void {
    const line = renderRecord(code, { ...values, [numberField]: this.#written + 1 });
    this.#written += 1;
    this.counts.set(code, (this.counts.get(code) ?? 0) + 1);
    try {
      encodeLine(line);
    } catch (err) {
      this.encodeError ??= err;
    }
  }
}

const CHUNK_BYTES = 64 * 1024;
const CR_LF = [0x0d, 0x0a] as const;

/** Writes records as bytes, numbering them from 1; `take` hands back what is waiting once it is worth sending. */
class ChunkSink implements RecordSink {
  #parts: Uint8Array[] = [];
  #size = 0;
  #written = 0;

  get written(): number {
    return this.#written;
  }

  add(code: RecordCode, values: Record<number, FieldValue>, numberField: number): void {
    const bytes = encodeLine(renderRecord(code, { ...values, [numberField]: this.#written + 1 }));
    const record = new Uint8Array(bytes.length + CR_LF.length);
    record.set(bytes);
    record.set(CR_LF, bytes.length);
    this.#parts.push(record);
    this.#size += record.length;
    this.#written += 1;
  }

  take(minimum = CHUNK_BYTES): Uint8Array | null {
    if (this.#size === 0 || this.#size < minimum) return null;
    const out = new Uint8Array(this.#size);
    let at = 0;
    for (const part of this.#parts) {
      out.set(part, at);
      at += part.length;
    }
    this.#parts = [];
    this.#size = 0;
    return out;
  }
}

const compareCodes = (a: IssuedDocType, b: IssuedDocType) => statutoryCode(a) - statutoryCode(b);
const nothing = (): { has(id: string): boolean } => ({ has: () => false });

/** `fn` run over every item of `pages`, each page's documents already in shekels. */
async function* shekelPages(pages: AsyncIterable<UniformFilePage>): AsyncGenerator<{ page: UniformFilePage; documents: UniformFileDocument[] }> {
  for await (const page of pages) yield { page, documents: page.documents.map(inShekels) };
}

export async function prepareUniformFile(input: UniformFileStreamInput): Promise<PreparedUniformFile> {
  const { issuer, source, range, primaryId, software } = input;
  const vat = issuer.vatId;
  const ledger = input.ledger ?? null;
  const books = ledger ? null : (input.books ?? null);
  const produced = israelTime(input.producedAt);
  const folder = folderOf(vat, produced);
  const shared = { dealerType: issuer.dealerType, categories: books?.categories ?? new Map<string, string>(), refunds: books?.refunds ?? new Map<string, JournalRefund>() };

  const catalog = new CatalogBuilder();
  const docsSink = new CountingSink();
  const journalSink = new CountingSink();
  const tailSink = new CountingSink();
  writeOpening(docsSink, vat, primaryId);

  const totals = new Map<IssuedDocType, { count: number; grossMinor: bigint }>();
  const latest = new Map<string, { documentDate: string; issuedAt: Date; account: CustomerAccount }>();
  const rangeCustomers = new Set<string>();
  const moved = new Map<string, { debit: bigint; credit: bigint }>();
  const accounts = new Map<string, BookAccount>();
  const rangeOriginals = new Map<string, { docType: IssuedDocType; number: number }>();
  const rangeSettled = new Set<string>();
  const expenseEntries: JournalEntry[] = [];
  let documents = 0;
  let entries = 0;
  let foreignExpenses = 0;
  let booksError: unknown = null;

  const noteCustomer = (doc: UniformFileDocument) => {
    const key = customerKey(doc);
    const seen = latest.get(key);
    if (!seen || isLaterDocument(doc, seen)) latest.set(key, { documentDate: doc.documentDate, issuedAt: doc.issuedAt, account: customerAccountOf(doc) });
    return key;
  };
  /** What the range's journal moves, and (to check the file can hold it) its lines written to the counting sink. */
  const foldRangeEntries = (journal: Pick<Journal, 'accounts' | 'entries'>, expensesOnly: boolean) => {
    for (const [key, account] of journal.accounts) accounts.set(key, account);
    for (const entry of journal.entries) {
      entries += 1;
      if (expensesOnly) expenseEntries.push(entry);
      for (const line of entry.lines) {
        const total = moved.get(line.account) ?? { debit: 0n, credit: 0n };
        if (line.side === 'D') total.debit += line.minor;
        else total.credit += line.minor;
        moved.set(line.account, total);
      }
      writeJournalEntry(journalSink, entry, entries, vat);
    }
  };

  for await (const { page, documents: docs } of shekelPages(source.fileOrder())) {
    for (const doc of docs) {
      catalog.add(doc);
      try {
        writeDocument(docsSink, doc, { issuer, originals: page.originals }, catalog.items);
      } catch (err) {
        if (err instanceof FieldOverflowError) throw new DocumentTooLargeError(doc.docType, doc.number);
        throw err;
      }
      documents += 1;
      const total = totals.get(doc.docType) ?? { count: 0, grossMinor: 0n };
      total.count += 1;
      total.grossMinor += doc.grossMinor;
      totals.set(doc.docType, total);
      rangeCustomers.add(noteCustomer(doc));
      if (doc.docType === 'CREDIT_NOTE' && doc.originalId) {
        const original = page.originals.get(doc.originalId);
        if (original) rangeOriginals.set(doc.originalId, original);
        if (page.settled.has(doc.originalId)) rangeSettled.add(doc.originalId);
      }
    }
    if (!books || booksError) continue;
    // A failure of the books is kept until the documents are all checked: a document too wide for the file is named first, as in the in-memory build.
    try {
      foldRangeEntries(buildJournal({ ...shared, documents: docs, expenses: [], settled: page.settled, originals: page.originals }), false);
    } catch (err) {
      booksError = err instanceof FieldOverflowError ? new BooksTooLargeError(err.message) : err;
    }
  }
  if (booksError) throw booksError;

  if (ledger) {
    for (const [key, account] of ledger.accounts) accounts.set(key, account);
    try {
      for await (const page of ledger.entries()) foldRangeEntries({ accounts: new Map(), entries: [...page] }, false);
    } catch (err) {
      throw err instanceof FieldOverflowError ? new BooksTooLargeError(err.message) : err;
    }
  }

  const opening = new Map<string, bigint>(ledger?.opening);
  const historyAccounts = new Map<string, BookAccount>();
  if (books) {
    try {
      const expenseJournal = buildJournal({ ...shared, documents: [], expenses: books.expenses, settled: nothing(), originals: new Map() });
      foreignExpenses = expenseJournal.foreignExpenses;
      foldRangeEntries(expenseJournal, true);
    } catch (err) {
      throw err instanceof FieldOverflowError ? new BooksTooLargeError(err.message) : err;
    }
    // Opening balances: what the history before the range posted; income and expense accounts open from 1 January of the range's year.
    const yearStart = `${range.from.slice(0, 4)}-01-01`;
    const foldHistory = (journal: Journal) => {
      for (const [key, account] of journal.accounts) historyAccounts.set(key, account);
      for (const entry of journal.entries) {
        for (const line of entry.lines) {
          const key = journal.accounts.get(line.account)?.pnl && entry.date < yearStart ? RETAINED.key : line.account;
          opening.set(key, (opening.get(key) ?? 0n) + signedOf(line.side, line.minor));
        }
      }
    };
    for await (const { page, documents: docs } of shekelPages(source.history())) {
      for (const doc of docs) noteCustomer(doc);
      const settled = { has: (id: string) => page.settled.has(id) || rangeSettled.has(id) };
      // A credit note's original is known to the journal only through the range's credit notes (what `buildUniformFile` was given): kept as it was, byte for byte; MUT-1926 fixes it.
      foldHistory(buildJournal({ ...shared, documents: docs, expenses: [], settled, originals: rangeOriginals }));
    }
    foldHistory(buildJournal({ ...shared, documents: [], expenses: books.historyExpenses, settled: nothing(), originals: new Map() }));
  }

  const { rows, trial } = accountRows({
    rangeCustomers,
    moved,
    opening,
    fixed: new Map<string, BookAccount>([...historyAccounts, ...accounts, ...(ledger ? [] : [[RETAINED.key, RETAINED] as const])]),
    customers: new Map([...(ledger?.customers ?? []), ...[...latest].map(([key, entry]) => [key, entry.account] as const)]),
    trialOf: books || ledger ? { entries, foreignExpenses } : null,
  });
  for (const row of rows) writeAccountRow(tailSink, vat, row);
  for (const item of catalog.items.values()) writeCatalogItem(tailSink, vat, item);
  const totalRecords = docsSink.written + journalSink.written + tailSink.written + 1;
  for (const sink of [docsSink, journalSink, tailSink]) if (sink.encodeError) throw sink.encodeError;

  // The record counts in the order the records are written: A100, the documents' (as they first appear), B100, B110, M100, Z900.
  const counts = new Map<RecordCode, number>();
  for (const sink of [docsSink, journalSink, tailSink]) for (const [code, count] of sink.counts) counts.set(code, (counts.get(code) ?? 0) + count);
  counts.set('Z900', 1);

  const byType = STATUTORY_DOC_TYPES.map((docType) => ({ docType, count: totals.get(docType)?.count ?? 0, grossMinor: totals.get(docType)?.grossMinor ?? 0n })).sort((a, b) => compareCodes(a.docType, b.docType));
  const ini = crlf(iniRecords({ input: { issuer, software, primaryId, range, books: books ?? ledger }, folder, produced, totalRecords, counts }));

  async function* bkmv(): AsyncGenerator<Uint8Array, void, undefined> {
    const out = new ChunkSink();
    writeOpening(out, vat, primaryId);
    for await (const { page, documents: docs } of shekelPages(source.fileOrder())) {
      for (const doc of docs) {
        writeDocument(out, doc, { issuer, originals: page.originals }, catalog.items);
        const chunk = out.take();
        if (chunk) yield chunk;
      }
    }
    if (books) {
      let index = 0;
      let nextExpense = 0;
      // On a day the documents' entries come before the expenses' (the in-memory build's stable sort by date).
      const expensesBefore = (date: string | null) => {
        while (nextExpense < expenseEntries.length && (date === null || expenseEntries[nextExpense]!.date < date)) {
          index += 1;
          writeJournalEntry(out, expenseEntries[nextExpense]!, index, vat);
          nextExpense += 1;
        }
      };
      for await (const { page, documents: docs } of shekelPages(source.journalOrder())) {
        for (const entry of buildJournal({ ...shared, documents: docs, expenses: [], settled: page.settled, originals: page.originals }).entries) {
          expensesBefore(entry.date);
          index += 1;
          writeJournalEntry(out, entry, index, vat);
          const chunk = out.take();
          if (chunk) yield chunk;
        }
      }
      expensesBefore(null);
    }
    if (ledger) {
      let index = 0;
      for await (const page of ledger.entries()) {
        for (const entry of page) {
          index += 1;
          writeJournalEntry(out, entry, index, vat);
        }
        const chunk = out.take();
        if (chunk) yield chunk;
      }
    }
    for (const row of rows) writeAccountRow(out, vat, row);
    for (const item of catalog.items.values()) writeCatalogItem(out, vat, item);
    if (out.written + 1 !== totalRecords) throw new Error(`uniform file: ${out.written + 1} records were written, ${totalRecords} counted (documents changed during the export)`);
    writeClosing(out, vat, primaryId, totalRecords);
    const rest = out.take(0);
    if (rest) yield rest;
  }

  return {
    folder,
    documents,
    totalRecords,
    recordCounts: [...counts].map(([code, count]) => ({ code, count })),
    byType,
    ...(trial ? { trialBalance: trial } : {}),
    ini,
    bkmv,
  };
}

/**
 * A source over documents already in memory (tests, and anything small): `pageSize` documents a page. `originals` and
 * `settled` are the whole file's, handed to every page; `historyDocuments` in the order the store gives them (type code, number).
 */
export function memoryUniformFileSource(args: {
  documents: readonly UniformFileDocument[];
  originals?: ReadonlyMap<string, { docType: IssuedDocType; number: number }>;
  historyDocuments?: readonly UniformFileDocument[];
  settled?: ReadonlySet<string>;
  pageSize?: number;
}): UniformFileSource {
  const { documents, originals = new Map(), historyDocuments = [], settled = new Set<string>(), pageSize = 500 } = args;
  async function* pagesOf(all: readonly UniformFileDocument[]): AsyncGenerator<UniformFilePage> {
    for (let i = 0; i < all.length; i += pageSize) yield { documents: all.slice(i, i + pageSize), originals, settled };
  }
  const byCode = [...documents].sort(byCodeThenNumber);
  const byDate = [...documents].sort((a, b) => (a.documentDate < b.documentDate ? -1 : a.documentDate > b.documentDate ? 1 : 0) || byCodeThenNumber(a, b));
  return { fileOrder: () => pagesOf(byCode), journalOrder: () => pagesOf(byDate), history: () => pagesOf(historyDocuments) };
}
