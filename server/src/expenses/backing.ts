import { billPaymentState, type BillMoney } from '../bills/state.js';
import type { ReceiptDocumentKind } from '../repositories/ports.js';

/**
 * MUT-2029 (epic MUT-2025): on a business profile every expense and bill carries the supplier documents filed to it and
 * a state derived from them and its money, never stored. Pure. These are wire identifiers; the words are the glossary's
 * (MUT-2026).
 *
 * Two rules, each defined once here:
 *  - **Proof of payment** is Needs receipt's rule (MUT-1421; `NO_PROOF_RECEIPT` in prisma.ts and the memory store read
 *    `NON_PROOF_KINDS`): any READY live receipt proves the payment unless it is a BILL (חשבונית עסקה), a CREDIT_NOTE, a DELIVERY_NOTE, an ORDER, OTHER (MUT-2177: papers carry no money; an unread kind still proves it) or,
 *    while `TAX_INVOICE_PROVES_PAYMENT` is false, a TAX_INVOICE alone (VAT law: a tax invoice bills, it does not say the
 *    money was paid; Books check R12 already reads it so). An unread kind still proves it, as Needs receipt has
 *    always counted it; Books check doesn't (tech debt MUT-2040, ADR-620).
 *  - **Deductible VAT** (input VAT the business may claim) needs a tax invoice: a READY live receipt of kind TAX_INVOICE
 *    or TAX_INVOICE_RECEIPT. Nothing else, an unread kind included, makes VAT deductible. Which VAT is claimed stays the
 *    accountant's call: the VAT summary splits the figure, it never drops one.
 */
/**
 * MUT-2029 (Basel's inbox, recommended "no", pending his answer): is a supplier's tax invoice on its own proof that it was
 * paid? The one switch: flipping it moves those expenses off or onto Needs receipt, the backing's `proof` and the To
 * review suggestion together.
 */
export const TAX_INVOICE_PROVES_PAYMENT = false;
export const NON_PROOF_KINDS: readonly ReceiptDocumentKind[] = ['BILL', 'CREDIT_NOTE', 'DELIVERY_NOTE', 'ORDER', 'OTHER', ...(TAX_INVOICE_PROVES_PAYMENT ? [] : (['TAX_INVOICE'] as const))];
export const TAX_INVOICE_KINDS = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT'] as const satisfies readonly ReceiptDocumentKind[];

export const EXPENSE_AWAITING = ['NEEDS_RECEIPT', 'WITHOUT_RECEIPT'] as const;
export type ExpenseAwaiting = (typeof EXPENSE_AWAITING)[number];
export const BILL_BACKING_STATES = ['TO_PAY', 'PARTLY_PAID', 'PAID'] as const;
export type BillBackingState = (typeof BILL_BACKING_STATES)[number];

export function isProofKind(kind: ReceiptDocumentKind | null | undefined): boolean {
  return !kind || !NON_PROOF_KINDS.includes(kind);
}

export function isTaxInvoiceKind(kind: ReceiptDocumentKind | null | undefined): boolean {
  return (TAX_INVOICE_KINDS as readonly string[]).includes(kind ?? '');
}

/** A READY, live receipt filed to an expense or a bill. */
export interface BackingReceipt {
  id: string;
  kind: ReceiptDocumentKind | null;
}

export interface SupplierDocument {
  receiptId: string;
  kind: ReceiptDocumentKind | null;
}

export interface ExpenseBacking {
  /** An expense is money already spent. */
  state: 'PAID';
  documents: SupplierDocument[];
  proof: boolean;
  vatDeductible: boolean;
  awaiting: ExpenseAwaiting | null;
}

export interface BillBacking {
  state: BillBackingState;
  documents: SupplierDocument[];
  vatDeductible: boolean;
}

/**
 * `billReceipts` (MUT-2069): the documents on the bill this expense paid (a bill payment's posted expense). They show
 * with the expense and make its VAT deductible, so a paid bill reads once, as Paid, with its tax invoice. Proof and
 * Needs receipt stay on the expense's own receipts, as Needs receipt's one rule body reads them (ADR-620).
 */
export function expenseBackingOf(expense: { receiptWaived?: boolean | null; approval?: string | null }, receipts: readonly BackingReceipt[], billReceipts: readonly BackingReceipt[] = []): ExpenseBacking {
  const proof = receipts.some((r) => isProofKind(r.kind));
  const all = [...receipts, ...billReceipts.filter((b) => !receipts.some((r) => r.id === b.id))];
  return {
    state: 'PAID',
    documents: all.map(documentOf),
    proof,
    vatDeductible: all.some((r) => isTaxInvoiceKind(r.kind)),
    awaiting: proof ? null : expense.receiptWaived ? 'WITHOUT_RECEIPT' : expense.approval === 'REJECTED' ? null : 'NEEDS_RECEIPT',
  };
}

/** TO_PAY / PARTLY_PAID / PAID: `billPaymentState` (credits count as paid, MUT-1800) under the glossary's state names. */
export function billBackingOf(bill: BillMoney, receipts: readonly BackingReceipt[]): BillBacking {
  const state = billPaymentState(bill);
  return {
    state: state === 'UNPAID' ? 'TO_PAY' : state === 'PARTIAL' ? 'PARTLY_PAID' : 'PAID',
    documents: receipts.map(documentOf),
    vatDeductible: receipts.some((r) => isTaxInvoiceKind(r.kind)),
  };
}

/**
 * MUT-2029 (D3, recommended A, pending Basel): a scan in To review read as a supplier's bill or tax invoice, with no
 * payment proof, is offered as To pay (the existing make-bill path files it as a bill). Business profiles only; the
 * person chooses. One seam: a different answer from Basel changes only this function.
 */
export function reviewSuggestionOf(business: boolean, kind: ReceiptDocumentKind | null | undefined): 'BILL' | null {
  return business && (kind === 'BILL' || kind === 'TAX_INVOICE') && !isProofKind(kind) ? 'BILL' : null;
}

function documentOf(r: BackingReceipt): SupplierDocument {
  return { receiptId: r.id, kind: r.kind };
}
