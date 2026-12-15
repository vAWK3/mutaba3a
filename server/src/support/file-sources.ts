import { isDownloadable, type AttachmentMimeType } from '../attachments/rules.js';
import { ApiError } from '../errors.js';
import type { ExpenseReceiptRecord, LedgerStore, ReceiptCursor, ReceiptLibraryItem } from '../repositories/ports.js';
import { decodeReceiptCursor, encodeReceiptCursor } from '../receipts/cursor.js';

/**
 * MUT-1999 (MUT-1427 S4b): the files a person can pick for a conversation message besides uploading one. A source
 * lists the stored files of one profile (scan-clean ones only) and resolves one of them to the object to copy. The
 * registry is the seam: MTB3A's own documents are the one provider now; the Docs add-on plugs in as another provider
 * (nothing is built for it). Free of HTTP, and never reads outside the profile it is given.
 *
 * A `sourceId` is `<provider>:<id>`, opaque to the clients.
 */
export const FILE_SOURCE_KINDS = ['receipt', 'bill', 'invoice', 'credit_note', 'document'] as const;
export type FileSourceKind = (typeof FILE_SOURCE_KINDS)[number];

export interface FileSourceItem {
  sourceId: string;
  kind: FileSourceKind;
  title: string;
  /** The document's own day (YYYY-MM-DD): its invoice date, else the filed expense's, else the day it was added. */
  date: string;
  mimeType: AttachmentMimeType;
  sizeBytes: number;
}

export interface FileSourcePage {
  items: FileSourceItem[];
  nextCursor: string | null;
}

/** What a copy needs of a source file: only ever one that is READY and scanned clean. */
export interface ResolvedFileSource {
  kind: FileSourceKind;
  storageKey: string;
  filename: string;
  mimeType: AttachmentMimeType;
  sizeBytes: number;
  /** The scanned object's version: the copy refuses an object that was replaced since. */
  generation: string | null;
  scannedAt: Date | null;
  scanEngine: string | null;
}

export interface FileSourceContext {
  /** The thread's profile: the only profile a source reads. */
  organizationId: string;
  /** MUT-56: false while ATTACHMENT_SCAN is off. */
  scanning: boolean;
}

export interface FileSourceProvider {
  /** The prefix of its `sourceId`s. */
  readonly id: string;
  list(ctx: FileSourceContext, query: { kind?: FileSourceKind | undefined; cursor?: string | undefined; limit: number }): Promise<FileSourcePage>;
  /** Null when there is no such file in this profile, or it is not READY and clean. */
  resolve(ctx: FileSourceContext, localId: string): Promise<ResolvedFileSource | null>;
}

export class FileSourceRegistry {
  private readonly byId = new Map<string, FileSourceProvider>();

  constructor(
    providers: readonly FileSourceProvider[],
    /** The provider the list reads while only one is shown (the picker lists MTB3A's documents). */
    private readonly defaultId: string,
  ) {
    for (const p of providers) this.byId.set(p.id, p);
  }

  async list(ctx: FileSourceContext, query: { kind?: FileSourceKind | undefined; cursor?: string | undefined; limit: number }): Promise<FileSourcePage> {
    const provider = this.byId.get(this.defaultId);
    return provider ? provider.list(ctx, query) : { items: [], nextCursor: null };
  }

  async resolve(ctx: FileSourceContext, sourceId: string): Promise<ResolvedFileSource | null> {
    const at = sourceId.indexOf(':');
    const provider = at > 0 ? this.byId.get(sourceId.slice(0, at)) : undefined;
    return provider ? provider.resolve(ctx, sourceId.slice(at + 1)) : null;
  }
}

export const MTB3A_SOURCE = 'mtb3a';

/** Pages the filtered list reads at most per request (a kind filter may skip many rows). */
const MAX_PAGES = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the document is called: its kind when the library knows it; a filed one is a receipt; a scan not yet read is a document. */
export function receiptSourceKind(r: Pick<ExpenseReceiptRecord, 'expenseId' | 'billId' | 'supplierCreditId' | 'documentKind'>): FileSourceKind {
  if (r.supplierCreditId || r.documentKind === 'CREDIT_NOTE') return 'credit_note';
  if (r.billId || r.documentKind === 'BILL') return 'bill';
  if (r.documentKind === 'TAX_INVOICE' || r.documentKind === 'TAX_INVOICE_RECEIPT') return 'invoice';
  if (r.documentKind === 'RECEIPT' || r.documentKind === 'CARD_SLIP' || r.expenseId) return 'receipt';
  return 'document';
}

function itemOf(r: ReceiptLibraryItem): FileSourceItem {
  const title = r.approved?.vendor ?? r.expense?.vendor ?? r.expense?.title ?? r.suggested?.vendorName?.value ?? r.filename;
  return { sourceId: `${MTB3A_SOURCE}:${r.id}`, kind: receiptSourceKind(r), title, date: r.invoiceOn ?? r.expense?.occurredOn ?? r.receivedOn, mimeType: r.mimeType as AttachmentMimeType, sizeBytes: r.sizeBytes };
}

/**
 * MTB3A's own documents: the profile's receipts library (receipts, the receipts on expenses and bills, tax invoices,
 * bills and credit notes read from a scan). Cheque photos, customer and payment attachments and issued documents'
 * copies are not offered yet (no schema work: they would be further kinds of this provider).
 */
export function mtb3aDocumentsSource(store: Pick<LedgerStore, 'expenseReceipts'>): FileSourceProvider {
  return {
    id: MTB3A_SOURCE,
    async list(ctx, query) {
      const items: FileSourceItem[] = [];
      let cursor: ReceiptCursor | null = query.cursor ? decodeReceiptCursor(query.cursor) : null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const read = await store.expenseReceipts.list(ctx.organizationId, {}, { limit: query.limit + 1, cursor });
        for (const row of read.items) {
          if (!isDownloadable(row, ctx.scanning) || (query.kind && receiptSourceKind(row) !== query.kind)) continue;
          items.push(itemOf(row));
          if (items.length === query.limit) return { items, nextCursor: encodeReceiptCursor({ createdAt: row.createdAt, id: row.id }) };
        }
        if (!read.nextCursor) return { items, nextCursor: null };
        cursor = read.nextCursor;
      }
      return { items, nextCursor: cursor ? encodeReceiptCursor(cursor) : null };
    },

    async resolve(ctx, localId) {
      if (!UUID_RE.test(localId)) return null;
      const r = await store.expenseReceipts.getById(ctx.organizationId, localId);
      if (!r || r.deletedAt !== null || r.organizationId !== ctx.organizationId || !isDownloadable(r, ctx.scanning)) return null;
      return { kind: receiptSourceKind(r), storageKey: r.storageKey, filename: r.filename, mimeType: r.mimeType as AttachmentMimeType, sizeBytes: r.sizeBytes, generation: r.objectGeneration ?? null, scannedAt: r.scannedAt ?? null, scanEngine: r.scanEngine ?? null };
    },
  };
}

export const sourceNotFound = (): ApiError => new ApiError('NOT_FOUND', 'Not found');
