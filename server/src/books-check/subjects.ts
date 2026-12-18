import { isDownloadable } from '../attachments/rules.js';
import type { Currency } from '../money.js';
import type { BooksCheckExpenseSubjectRow, BooksCheckFindingRecord, BooksCheckReceiptSubjectRow, LedgerStore } from '../repositories/ports.js';
import { receiptFieldsOf } from './snapshot.js';

/**
 * MUT-1219 (epic MUT-1055): what the books-check views draw of the records a finding names, so a report or a receipt's
 * checks need no call per record. Receipts read `approved ?? suggested` as the engine does (plan D2); nothing else
 * leaves the store (no notes, no hashes, no storage keys). Every finding's records come from one store read.
 */

/** Which document of a payment this is, as far as its file name or printed number says; null when neither says. */
export type DocumentKind = 'invoice' | 'receipt';

/** A receipt's place in its finding: R1's kept file and its copies; R2's documents of one payment. */
export type CheckRole = 'copy' | 'original' | 'invoice' | 'receipt' | 'document';

export interface ReceiptSubject {
  id: string;
  vendorName: string | null;
  /** Minor units, digits only. */
  totalMinor: string | null;
  currency: string | null;
  date: string | null;
  time: string | null;
  documentNumber: string | null;
  filingStatus: BooksCheckReceiptSubjectRow['filingStatus'];
  expenseId: string | null;
  kind: DocumentKind | null;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png';
  /** The file can be shown now (uploaded, and scanned clean where scanning runs). */
  hasPreview: boolean;
}

export interface ExpenseSubject {
  id: string;
  vendorName: string | null;
  /** Minor units, digits only (a minus sign never: expenses are positive). */
  amountMinor: string;
  currency: Currency;
  occurredOn: string;
  occurredTime: string | null;
  categoryId: string | null;
  hasReceipt: boolean;
  /** MUT-308: a bill payment posted it; it changes only through the payment. */
  postedByBill: boolean;
}

export interface Subjects {
  receipts: Record<string, ReceiptSubject>;
  expenses: Record<string, ExpenseSubject>;
}

// "Tax invoice-receipt" and «חשבונית מס קבלה» are receipts: the payment's proof. So the receipt words are read first.
const RECEIPT_WORDS = /receipt|rcpt|קבלה|إيصال|ايصال/iu;
const INVOICE_WORDS = /invoice|(?:^|[^\p{L}])inv(?:[^\p{L}]|$)|חשבונית|فاتور[ةه]/iu;

/** MUT-1421: the receipt's own kind, as the books check's two (proof of payment, or an invoice), when the reader or the person said it. */
const KIND_OF: Record<string, DocumentKind | null> = { RECEIPT: 'receipt', TAX_INVOICE_RECEIPT: 'receipt', CARD_SLIP: 'receipt', BILL: 'invoice', TAX_INVOICE: 'invoice', CREDIT_NOTE: null, DELIVERY_NOTE: null, ORDER: null, OTHER: null };

/** The stored `documentKind` first; where it was never read, the filename's and the number's words (the older rule). */
export function documentKindOf(filename: string, documentNumber: string | null, stored: string | null = null): DocumentKind | null {
  // MUT-1799: a credit note is neither proof of payment nor an invoice to match; its filename's «חשבונית» never makes it one.
  if (stored === 'CREDIT_NOTE') return null;
  if (stored && Object.hasOwn(KIND_OF, stored) && KIND_OF[stored]) return KIND_OF[stored];
  const text = `${filename} ${documentNumber ?? ''}`.normalize('NFKC');
  if (RECEIPT_WORDS.test(text)) return 'receipt';
  if (INVOICE_WORDS.test(text)) return 'invoice';
  return null;
}

export function receiptSubjectOf(row: BooksCheckReceiptSubjectRow, scanning: boolean): ReceiptSubject {
  const f = receiptFieldsOf(row);
  return {
    id: row.id,
    vendorName: f.vendorName,
    totalMinor: f.totalMinor === null ? null : f.totalMinor.toString(),
    currency: f.currency,
    date: f.date,
    time: f.time,
    documentNumber: f.documentNumber,
    filingStatus: row.filingStatus,
    expenseId: row.expenseId,
    kind: documentKindOf(row.filename, f.documentNumber, row.documentKind ?? null),
    // The upload route takes these three only (AttachmentMimeTypeSchema), as serializeExpenseReceipt reads them.
    mimeType: row.mimeType as ReceiptSubject['mimeType'],
    hasPreview: isDownloadable(row.scanStatus ? { status: row.status, scanStatus: row.scanStatus } : { status: row.status }, scanning),
  };
}

export function expenseSubjectOf(row: BooksCheckExpenseSubjectRow): ExpenseSubject {
  return {
    id: row.id,
    vendorName: row.vendor,
    amountMinor: row.amountMinor.toString(),
    // Expenses are written in a supported currency only (parseExpenseAmount).
    currency: row.currency as Currency,
    occurredOn: row.occurredOn,
    occurredTime: row.occurredTime,
    categoryId: row.categoryId,
    hasReceipt: row.readyReceipts > 0,
    postedByBill: row.billId !== null && row.billPaymentId !== null,
  };
}

/** Every receipt and expense the findings name (candidates included), each once, sorted. */
export function subjectIdsOf(findings: readonly BooksCheckFindingRecord[]): { receiptIds: string[]; expenseIds: string[] } {
  const receipts = new Set<string>();
  const expenses = new Set<string>();
  for (const f of findings) {
    for (const id of f.refs.receiptIds) receipts.add(id);
    for (const id of f.refs.expenseIds) expenses.add(id);
    for (const c of f.refs.candidates) expenses.add(c.expenseId);
  }
  return { receiptIds: [...receipts].sort(), expenseIds: [...expenses].sort() };
}

/** R1: `original` for the kept file (`keepReceiptId`), `copy` for the rest; R2: the document's kind, else `document`. */
export function checkRole(finding: BooksCheckFindingRecord, receiptId: string, kind: DocumentKind | null): CheckRole | null {
  if (finding.rule === 'R1') return finding.actionArgs.keepReceiptId === receiptId ? 'original' : 'copy';
  if (finding.rule === 'R2') return kind ?? 'document';
  return null;
}

/** The subjects of these findings, from one store read (one query per table). A deleted record is absent. */
export async function loadSubjects(store: Pick<LedgerStore, 'booksCheck'>, organizationId: string, findings: readonly BooksCheckFindingRecord[], scanning: boolean): Promise<Subjects> {
  const { receiptIds, expenseIds } = subjectIdsOf(findings);
  if (receiptIds.length === 0 && expenseIds.length === 0) return { receipts: {}, expenses: {} };
  const rows = await store.booksCheck.subjects(organizationId, receiptIds, expenseIds);
  return {
    receipts: Object.fromEntries(rows.receipts.map((r) => [r.id, receiptSubjectOf(r, scanning)])),
    expenses: Object.fromEntries(rows.expenses.map((e) => [e.id, expenseSubjectOf(e)])),
  };
}

/**
 * MUT-2089: the findings whose records are all still there for this caller: a receipt or expense deleted since the run
 * (or out of the caller's view) leaves its finding out, never a row with no record. A candidate that went is dropped
 * from the list (R5's chosen expense is in `expenseIds`, so its finding goes with it). The next run resolves them for good.
 */
export function liveFindings(findings: readonly BooksCheckFindingRecord[], subjects: Subjects): BooksCheckFindingRecord[] {
  const out: BooksCheckFindingRecord[] = [];
  for (const f of findings) {
    if (!f.refs.receiptIds.every((id) => subjects.receipts[id]) || !f.refs.expenseIds.every((id) => subjects.expenses[id])) continue;
    const candidates = f.refs.candidates.filter((c) => subjects.expenses[c.expenseId]);
    out.push(candidates.length === f.refs.candidates.length ? f : { ...f, refs: { ...f.refs, candidates } });
  }
  return out;
}

/** The part of `all` one finding names, leaving out `exceptReceiptId` (the receipt whose checks these are). */
export function subjectsOfFinding(all: Subjects, finding: BooksCheckFindingRecord, exceptReceiptId: string | null): Subjects {
  const { receiptIds, expenseIds } = subjectIdsOf([finding]);
  return {
    receipts: Object.fromEntries(receiptIds.filter((id) => id !== exceptReceiptId && all.receipts[id]).map((id) => [id, all.receipts[id]!])),
    expenses: Object.fromEntries(expenseIds.filter((id) => all.expenses[id]).map((id) => [id, all.expenses[id]!])),
  };
}
