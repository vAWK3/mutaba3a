import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { AttachmentStorage } from '../attachments/storage.js';
import { formatMoney, type Currency } from '../money.js';
import { DOCUMENTS_INDEX_COLUMNS, INDEX_COLUMNS, headersOf } from './columns.js';
import { csvDocument, type CsvCell } from './csv.js';
import type { IssuedLine, PeriodReceipt, PeriodRows } from './rows.js';

/**
 * MUT-314 (ADR-248, D8, D10): the receipts zip, streamed. Receipts go one at a time, in Ref order, as
 * `receipts/<Ref>-<n>.<ext>` (STORE: they are compressed already), each read from the bucket a chunk at a time; then
 * `index.csv` (DEFLATE) is written last, so its Status column is exact; then the central directory.
 *
 * MUT-1170: the documents zip is the same stream with `issued/` after `receipts/`: each issued document's signed PDF,
 * fetched one at a time (`issuedPdf`), so memory holds one PDF at most; its index.csv has a Kind column.
 *
 * - A file that can't be had (null, a throw, or no first chunk within the idle limit) is skipped and listed
 *   `missing`; the rest of the zip is whole, and one error is logged per zip with the count.
 * - A receipt that fails after its first bytes went out can't be taken back: the stream errors, the central directory
 *   is never written, and the client sees a broken download rather than a zip that looks whole.
 * - `return()` (the client went away) cancels the bucket read in flight and terminates the zip.
 * Memory: one bucket chunk (or one issued PDF) plus fflate's buffer, whatever the zip's size. No ZIP64: the caps keep it
 * far below.
 */
export const ZIP_MIME = 'application/zip';
export const RECEIPT_IDLE_MS = 30_000;

export interface ReceiptsZipOptions {
  storage: Pick<AttachmentStorage, 'read'>;
  /** MUT-56: false in the signed-out portal (no scanner); a file goes into the zip only when it was scanned clean. */
  scanning?: boolean;
  onMissing(count: number): void;
  idleMs?: number;
}

/** MUT-1170: an issued document's PDF, as the zip carries it. */
export interface IssuedPdfFile {
  bytes: Uint8Array;
  /** `original`: the signed original as kept; `copy`: a signed copy made for this download. */
  print: 'original' | 'copy';
  /** MUT-2800: the file's name when what it holds says more than the planned one. */
  path?: string;
}

export interface DocumentsZipOptions extends Omit<ReceiptsZipOptions, 'onMissing'> {
  /** The document's signed PDF; a throw (or null) lists it `missing`. */
  issuedPdf(line: IssuedLine): Promise<IssuedPdfFile | null>;
  /** Once per zip, when anything is missing. */
  onMissing(missing: { receipts: number; issued: number }): void;
}

class IdleTimeout extends Error {
  constructor() {
    super('receipt read went idle');
  }
}

function withIdle<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const idle = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new IdleTimeout()), ms)));
  return Promise.race([promise, idle]).finally(() => clearTimeout(timer));
}

/** What the writer needs of a receipt file: where it is, and whether it went in. */
interface PlannedFile {
  kind: 'receipt';
  receipt: PeriodReceipt;
  status: 'ok' | 'missing';
}

interface PlannedReceipt extends PlannedFile {
  ref: string;
  date: string;
  vendor: string | null;
  currency: string;
  amount: string;
  rowId: string;
}

interface PlannedIssued {
  kind: 'issued';
  line: IssuedLine;
  amount: string;
  status: 'ok' | 'missing';
  print: IssuedPdfFile['print'] | null;
}

type Planned = PlannedFile | PlannedIssued;

function plannedReceipts(rows: PeriodRows): PlannedReceipt[] {
  return rows.expenses.flatMap((line) =>
    line.receipts.map((receipt) => ({
      kind: 'receipt' as const,
      receipt,
      ref: line.ref,
      date: line.record.occurredOn,
      vendor: line.vendor,
      currency: line.record.currency,
      amount: formatMoney({ minor: line.record.amountMinor, currency: line.record.currency as Currency }),
      rowId: line.record.id,
      status: 'ok' as const,
    })),
  );
}

export function receiptsZip(rows: PeriodRows, options: ReceiptsZipOptions): AsyncIterator<Uint8Array> {
  const planned = plannedReceipts(rows);
  return streamZip(planned, options, null, () => {
    // Review (MUT-314): a link's index has no Row id (its visitor gets no ids); the Ref names the row.
    const columns = rows.forLink ? INDEX_COLUMNS.filter((c) => c.key !== 'rowId') : INDEX_COLUMNS;
    const lines: CsvCell[][] = [
      headersOf(columns, rows.lang),
      ...planned.map((p): CsvCell[] => [{ text: p.receipt.path }, { text: p.ref }, { raw: p.date }, { text: p.vendor ?? '' }, { raw: p.currency }, { raw: p.amount }, { raw: p.status }, ...(rows.forLink ? [] : [{ raw: p.rowId }])]),
    ];
    const missing = planned.filter((p) => p.status === 'missing').length;
    if (missing > 0) options.onMissing(missing);
    return lines;
  });
}

/** MUT-1336: one file of a selection zip, and its index.csv line once its status is known. */
export interface SelectionFile {
  receipt: PeriodReceipt;
  cells(status: 'ok' | 'missing'): CsvCell[];
}

/**
 * MUT-1336: the receipts library's selection zip: `receipts/` in the order given, then index.csv. The same writer as the
 * period's receipts zip: files not scanned clean are never read and are listed `missing`, as there.
 */
export function selectionZip(files: readonly SelectionFile[], header: string[], options: ReceiptsZipOptions): AsyncIterator<Uint8Array> {
  const planned: PlannedFile[] = files.map((f) => ({ kind: 'receipt' as const, receipt: f.receipt, status: 'ok' as const }));
  return streamZip(planned, options, null, () => {
    const lines: CsvCell[][] = [header, ...files.map((f, i) => f.cells(planned[i]!.status))];
    const missing = planned.filter((p) => p.status === 'missing').length;
    if (missing > 0) options.onMissing(missing);
    return lines;
  });
}

/** MUT-1170: `receipts/` exactly as the receipts zip holds it, then `issued/`, then index.csv over both. */
export function documentsZip(rows: PeriodRows, issued: readonly IssuedLine[], options: DocumentsZipOptions): AsyncIterator<Uint8Array> {
  const receipts = plannedReceipts(rows);
  const documents: PlannedIssued[] = issued.map((line) => ({
    kind: 'issued',
    line,
    amount: formatMoney({ minor: line.document.grossMinor, currency: line.document.currency as Currency }),
    status: 'ok',
    print: null,
  }));
  return streamZip([...receipts, ...documents], options, options.issuedPdf, () => {
    // A link never gets a documents ticket; the Row id rule stays the receipts zip's all the same.
    const columns = rows.forLink ? DOCUMENTS_INDEX_COLUMNS.filter((c) => c.key !== 'rowId') : DOCUMENTS_INDEX_COLUMNS;
    const id = (value: string): CsvCell[] => (rows.forLink ? [] : [{ raw: value }]);
    const lines: CsvCell[][] = [
      headersOf(columns, rows.lang),
      ...receipts.map((p): CsvCell[] => [{ raw: 'receipt' }, { text: p.receipt.path }, { text: p.ref }, { raw: p.date }, { text: p.vendor ?? '' }, { raw: p.currency }, { raw: p.amount }, { raw: p.status }, { raw: '' }, { raw: '' }, ...id(p.rowId)]),
      ...documents.map((p): CsvCell[] => [
        { raw: 'issued' },
        { text: p.line.path },
        { text: p.line.ref },
        { raw: p.line.document.documentDate },
        { text: p.line.client ?? '' },
        { raw: p.line.document.currency },
        { raw: p.amount },
        { raw: p.status },
        { raw: p.print ?? '' },
        { text: p.line.document.customerOrderRef ?? '' },
        ...id(p.line.document.id),
      ]),
    ];
    const missing = { receipts: receipts.filter((p) => p.status === 'missing').length, issued: documents.filter((p) => p.status === 'missing').length };
    if (missing.receipts + missing.issued > 0) options.onMissing(missing);
    return lines;
  });
}

/**
 * MUT-1636: the issued documents' selection zip: each document's PDF at the top (the signed original as kept, else a
 * signed copy), and no index. One that cannot be produced is left out and reported once through `onMissing`.
 */
export function issuedSelectionZip(lines: readonly IssuedLine[], options: Pick<DocumentsZipOptions, 'idleMs' | 'issuedPdf'> & { onMissing(missing: number): void }): AsyncIterator<Uint8Array> {
  const planned: PlannedIssued[] = lines.map((line) => ({ kind: 'issued', line, amount: '', status: 'ok', print: null }));
  // No receipt is read here, so there is no storage to hand the writer.
  const inner = streamZip(planned, { storage: null as never, scanning: false, ...(options.idleMs ? { idleMs: options.idleMs } : {}) }, options.issuedPdf, null);
  let reported = false;
  return {
    async next() {
      const result = await inner.next();
      if (result.done && !reported) {
        reported = true;
        const missing = planned.filter((p) => p.status === 'missing').length;
        if (missing > 0) options.onMissing(missing);
      }
      return result;
    },
    return: () => inner.return!(),
  };
}

/** The one streaming writer: every planned file in order, then index.csv (its lines made last), then the directory. */
function streamZip(planned: Planned[], options: Pick<ReceiptsZipOptions, 'storage' | 'scanning' | 'idleMs'>, issuedPdf: DocumentsZipOptions['issuedPdf'] | null, indexLines: (() => CsvCell[][]) | null): AsyncIterator<Uint8Array> {
  const idleMs = options.idleMs ?? RECEIPT_IDLE_MS;
  const queue: Uint8Array[] = [];
  let failure: unknown = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else queue.push(chunk);
  });
  let next = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let entry: ZipPassThrough | null = null;
  let finished = false;
  let cancelled = false;

  function writeIndex(): void {
    if (indexLines) {
      const index = new ZipDeflate('index.csv', { level: 6 });
      zip.add(index);
      index.push(strToU8(csvDocument(indexLines())), true);
    }
    zip.end();
    finished = true;
  }

  /** Opens the next receipt; a missing one is marked and skipped. The entry starts only with its first chunk. */
  async function openReceipt(item: PlannedFile): Promise<void> {
    try {
      // MUT-56: an unscanned, infected or unchecked file is never streamed; it is marked missing, like a file that is gone.
      if (options.scanning !== false && item.receipt.scanStatus !== 'CLEAN') throw new Error('not scanned clean');
      const stream = await withIdle(options.storage.read(item.receipt.storageKey, item.receipt.objectGeneration), idleMs);
      if (!stream) throw new Error('no such object');
      const opened = stream.getReader();
      reader = opened;
      const first = await withIdle(opened.read(), idleMs);
      entry = new ZipPassThrough(item.receipt.path);
      entry.mtime = item.receipt.createdAt;
      zip.add(entry);
      if (first.done) finishEntry();
      else entry.push(first.value);
    } catch {
      if (cancelled) return;
      item.status = 'missing';
      void reader?.cancel().catch(() => undefined);
      reader = null;
      entry = null;
    }
  }

  /** MUT-1170: one issued PDF, whole (STORE: a PDF is compressed already); none, or a throw, lists it missing. */
  async function openIssued(item: PlannedIssued): Promise<void> {
    let file: IssuedPdfFile | null = null;
    try {
      file = issuedPdf ? await issuedPdf(item.line) : null;
    } catch {
      file = null;
    }
    if (cancelled) return;
    if (!file) {
      item.status = 'missing';
      return;
    }
    item.print = file.print;
    const pdf = new ZipPassThrough(file.path ?? item.line.path);
    pdf.mtime = item.line.document.issuedAt;
    zip.add(pdf);
    pdf.push(file.bytes, true);
  }

  function finishEntry(): void {
    entry?.push(new Uint8Array(0), true);
    entry = null;
    reader = null;
  }

  async function step(): Promise<void> {
    if (reader && entry) {
      const chunk = await withIdle(reader.read(), idleMs);
      if (chunk.done) finishEntry();
      else entry.push(chunk.value);
      return;
    }
    const item = planned[next];
    if (item) {
      next += 1;
      await (item.kind === 'receipt' ? openReceipt(item) : openIssued(item));
      return;
    }
    writeIndex();
  }

  return {
    async next(): Promise<IteratorResult<Uint8Array>> {
      while (queue.length === 0) {
        if (failure) throw failure;
        if (cancelled || finished) return { done: true, value: undefined };
        await step();
      }
      return { done: false, value: queue.shift()! };
    },
    async return(): Promise<IteratorResult<Uint8Array>> {
      cancelled = true;
      await reader?.cancel().catch(() => undefined);
      zip.terminate();
      queue.length = 0;
      return { done: true, value: undefined };
    },
  };
}
