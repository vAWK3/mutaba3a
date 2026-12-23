import { ApiError, apiErrorReason, type BillDetail, type ExpenseDetail } from '../api/client';

/**
 * MUT-2178 (epic MUT-2175, ADR-643): the pure side of Linked papers. The kinds, the row of a paper, the primary
 * button's outcome (the LP-5 table of ux-refined §2.1) and the payment a receipt is offered for. Nothing here reads a
 * server or the DOM, so one table test covers it and the portal and the Link to… drawer share it.
 */
export type PaperKind = 'DELIVERY_NOTE' | 'ORDER' | 'TAX_INVOICE' | 'RECEIPT' | 'CREDIT_NOTE' | 'OTHER';
/** The chips, in the order the UX gives. */
export const PAPER_KINDS: readonly PaperKind[] = ['DELIVERY_NOTE', 'ORDER', 'TAX_INVOICE', 'RECEIPT', 'CREDIT_NOTE', 'OTHER'];
export type TargetType = 'issued' | 'bill' | 'expense';
export type LinkOutcome = 'linked' | 'attached_receipt' | 'attached_payment' | 'apply_credit';

/** MUT-429: why the server refused a link onto an expense; anything else (and any other target) is `other`. */
export type LinkRefusal = 'full' | 'expenseGone' | 'alreadyFiled' | 'other';

export function linkRefusalOf(error: unknown, targetType: TargetType): LinkRefusal {
  if (targetType !== 'expense' || !(error instanceof ApiError)) return 'other';
  if (error.status === 422 && apiErrorReason(error) === 'TOO_MANY_RECEIPTS') return 'full';
  if (error.status === 404 && apiErrorReason(error) === 'EXPENSE_NOT_FOUND') return 'expenseGone';
  if (error.status === 409) return 'alreadyFiled';
  return 'other';
}

/** A bill payment whose posted expense has no receipt yet. */
export interface WaitingPayment {
  billPaymentId: string;
  expenseId: string;
  paidOn: string;
}

export interface OutcomeInput {
  target: TargetType;
  kind: PaperKind | null;
  creditsOn: boolean;
  /** An expense with no receipt of its own (a paper never counts). */
  expenseNeedsReceipt: boolean;
  /** A bill that can still take a credit note (open, with something left). */
  billOpen: boolean;
  waiting: readonly WaitingPayment[];
  /** The payment the person chose (the radio); null = the default. */
  paymentId: string | null;
}

export interface Resolved {
  outcome: LinkOutcome;
  /** `hosted.linkedDocs.<labelKey>` */
  labelKey: 'link' | 'attachAsReceipt' | 'attachToPayment' | 'applyToBill' | 'applyToExpense';
  payment: WaitingPayment | null;
}

const MONEY_PROOF: readonly PaperKind[] = ['RECEIPT', 'TAX_INVOICE'];

/** The newest payment, unless the person chose one. */
export function choosePayment(waiting: readonly WaitingPayment[], paymentId: string | null): WaitingPayment | null {
  if (waiting.length === 0) return null;
  return waiting.find((p) => p.billPaymentId === paymentId) ?? [...waiting].sort((a, b) => (a.paidOn < b.paidOn ? 1 : a.paidOn > b.paidOn ? -1 : 0))[0] ?? null;
}

export function resolveOutcome(input: OutcomeInput): Resolved {
  const linked: Resolved = { outcome: 'linked', labelKey: 'link', payment: null };
  const { kind, target } = input;
  if (!kind || target === 'issued') return linked;
  if (kind === 'CREDIT_NOTE' && input.creditsOn) {
    if (target === 'bill' && input.billOpen) return { outcome: 'apply_credit', labelKey: 'applyToBill', payment: null };
    if (target === 'expense') return { outcome: 'apply_credit', labelKey: 'applyToExpense', payment: null };
    return linked;
  }
  if (MONEY_PROOF.includes(kind)) {
    if (target === 'expense' && input.expenseNeedsReceipt) return { outcome: 'attached_receipt', labelKey: 'attachAsReceipt', payment: null };
    if (target === 'bill') {
      const payment = choosePayment(input.waiting, input.paymentId);
      if (payment) return { outcome: 'attached_payment', labelKey: 'attachToPayment', payment };
    }
  }
  return linked;
}

/** The payments of a bill that the receipt could be filed on: posted, and no receipt row in `linked[]` yet. */
export function waitingPayments(bill: Pick<BillDetail, 'payments' | 'linked'>): WaitingPayment[] {
  const covered = new Set((bill.linked ?? []).filter((l) => l.source === 'PAYMENT_RECEIPT').map((l) => l.billPaymentId));
  return bill.payments
    .filter((p) => p.status === 'POSTED' && p.postedExpenseId && !covered.has(p.billPaymentId))
    .map((p) => ({ billPaymentId: p.billPaymentId, expenseId: p.postedExpenseId as string, paidOn: p.paidOn }));
}

export const isPaperKind = (kind: string | null | undefined) => kind === 'DELIVERY_NOTE' || kind === 'ORDER' || kind === 'OTHER';

export function expenseNeedsReceipt(expense: Pick<ExpenseDetail, 'receipts'>): boolean {
  return !expense.receipts.some((r) => !isPaperKind(r.documentKind));
}

/** One row of Linked documents, whatever the target. */
export interface LinkedRowModel {
  key: string;
  /** A money row (chain, payment receipt, credit, the bill's file) or a paper. Only a paper opens the viewer and unlinks. */
  row: 'paper' | 'receipt' | 'credit_note' | 'bill_file' | 'chain';
  kind: PaperKind | 'BILL' | 'UNREAD' | null;
  number: string | null;
  date: string | null;
  fileType: 'PDF' | 'IMAGE' | null;
  /** The money row's own second line (a credit's date · amount), used instead of date · file type. */
  sub?: string;
  /** The receipt (bill, expense) or attachment (issued) the viewer opens. */
  fileId: string | null;
  current?: boolean;
  /** Shown as uploading or reading; set by the pending list, never by the server. */
  state?: 'uploading' | 'reading' | 'failed';
  progress?: number;
}

export function paperRowOf(source: 'BILL_FILE' | 'PAYMENT_RECEIPT' | 'CREDIT' | 'PAPER', item: { receiptId: string | null; creditId?: string | null; kind: string | null; number: string | null; date: string | null; fileType: 'PDF' | 'IMAGE' | null; amount: string | null }): LinkedRowModel {
  const row = source === 'PAPER' ? 'paper' : source === 'CREDIT' ? 'credit_note' : source === 'BILL_FILE' ? 'bill_file' : 'receipt';
  return { key: `${source}:${item.receiptId ?? item.creditId ?? item.number ?? ''}`, row, kind: (item.kind as PaperKind | null) ?? null, number: item.number, date: item.date, fileType: item.fileType, fileId: item.receiptId, ...(source === 'BILL_FILE' ? { current: true } : {}) };
}

/** Can the list show anything for this person: write access, or rows beyond the current one. */
export function listVisibility(input: { canWrite: boolean; rowsOtherThanCurrent: number }): 'link-only' | 'list' | 'list-no-link' | 'none' {
  if (input.rowsOtherThanCurrent === 0) return input.canWrite ? 'link-only' : 'none';
  return input.canWrite ? 'list' : 'list-no-link';
}
