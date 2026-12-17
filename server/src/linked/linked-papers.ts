import type { ExpenseReceiptRecord, ReceiptDocumentKind, SupplierCreditOnTarget } from '../repositories/ports.js';
import { formatMoney, type Currency } from '../money.js';

/**
 * MUT-2177 (epic MUT-2175, ADR-640): the derived `linked[]` of a bill and an expense: the papers around it, read from the
 * links that already exist (its files, the receipts on its payments, the credits applied to it). Pure, never stored, no
 * money maths: a paper carries no money, a credit row shows the amount the application already holds.
 *
 * Order (the UX's, ux-refined §1.1): the bill's own files, the receipt filed on each payment's posted expense by payment
 * date, each applied credit, then papers in link order. An expense lists credits then papers; its own receipts stay in
 * their own block and are not repeated. At most `MAX_LINKED` rows.
 */
export const MAX_LINKED = 50;

/** A file of one of these kinds is a paper beside the document, never the document's own proof. */
export const PAPER_KINDS: readonly ReceiptDocumentKind[] = ['DELIVERY_NOTE', 'ORDER', 'OTHER'];

export type LinkedSource = 'BILL_FILE' | 'PAYMENT_RECEIPT' | 'CREDIT' | 'PAPER';

export interface LinkedItem {
  source: LinkedSource;
  /** The receipt (file) this row opens; null only for a credit with no file. */
  receiptId: string | null;
  /** The supplier credit, for a CREDIT row. */
  creditId: string | null;
  /** The bill payment whose posted expense holds the file, for a PAYMENT_RECEIPT row. */
  billPaymentId: string | null;
  kind: ReceiptDocumentKind | null;
  /** The number the document prints, when read or set. */
  number: string | null;
  date: string | null;
  fileType: 'PDF' | 'IMAGE' | null;
  /** The applied amount, for a CREDIT row only. */
  amount: string | null;
}

export function isPaperKind(kind: ReceiptDocumentKind | null | undefined): boolean {
  return !!kind && PAPER_KINDS.includes(kind);
}

function fileTypeOf(mime: string): 'PDF' | 'IMAGE' | null {
  return mime === 'application/pdf' ? 'PDF' : mime.startsWith('image/') ? 'IMAGE' : null;
}

function receiptRow(source: LinkedSource, r: ExpenseReceiptRecord, billPaymentId: string | null = null): LinkedItem {
  return {
    source,
    receiptId: r.id,
    creditId: null,
    billPaymentId,
    kind: r.documentKind ?? null,
    number: r.suggested?.documentNumber?.value ?? null,
    date: r.approved?.occurredOn ?? r.suggested?.date?.value ?? r.receivedOn ?? null,
    fileType: fileTypeOf(r.mimeType),
    amount: null,
  };
}

function creditRow(entry: SupplierCreditOnTarget): LinkedItem {
  return {
    source: 'CREDIT',
    receiptId: entry.receiptId,
    creditId: entry.credit.id,
    billPaymentId: null,
    kind: 'CREDIT_NOTE',
    number: entry.credit.reference ?? null,
    date: entry.credit.issueDate,
    fileType: null,
    amount: formatMoney({ minor: entry.application.amountMinor, currency: entry.credit.currency as Currency }),
  };
}

const byCreated = (a: ExpenseReceiptRecord, b: ExpenseReceiptRecord) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1);
const READY = (r: ExpenseReceiptRecord) => r.status === 'READY' && r.deletedAt === null;

export interface BillLinkedInput {
  /** The files filed on the bill. */
  receipts: readonly ExpenseReceiptRecord[];
  /** Per payment (any order): its date and the files on the expense it posted. */
  payments: readonly { billPaymentId: string; paidOn: string; receipts: readonly ExpenseReceiptRecord[] }[];
  credits: readonly SupplierCreditOnTarget[];
}

export function linkedOfBill(input: BillLinkedInput): LinkedItem[] {
  const own = input.receipts.filter(READY).sort(byCreated);
  const payments = [...input.payments].sort((a, b) => (a.paidOn < b.paidOn ? -1 : a.paidOn > b.paidOn ? 1 : a.billPaymentId < b.billPaymentId ? -1 : 1));
  const rows: LinkedItem[] = [
    ...own.filter((r) => !isPaperKind(r.documentKind)).map((r) => receiptRow('BILL_FILE', r)),
    ...payments.flatMap((p) => p.receipts.filter(READY).sort(byCreated).map((r) => receiptRow('PAYMENT_RECEIPT', r, p.billPaymentId))),
    ...input.credits.map(creditRow),
    ...own.filter((r) => isPaperKind(r.documentKind)).map((r) => receiptRow('PAPER', r)),
  ];
  return rows.slice(0, MAX_LINKED);
}

export interface ExpenseLinkedInput {
  receipts: readonly ExpenseReceiptRecord[];
  credits: readonly SupplierCreditOnTarget[];
}

export function linkedOfExpense(input: ExpenseLinkedInput): LinkedItem[] {
  const papers = input.receipts.filter(READY).filter((r) => isPaperKind(r.documentKind)).sort(byCreated).map((r) => receiptRow('PAPER', r));
  return [...input.credits.map(creditRow), ...papers].slice(0, MAX_LINKED);
}
