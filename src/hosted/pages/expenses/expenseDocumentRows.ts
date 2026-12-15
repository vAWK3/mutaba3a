import type { Bill, Currency, ExpenseListItem, WithoutBucketCurrency } from '../../api/client';
import { decimalToMinorString, minorStringToDecimal } from '../../format/minor';
import type { ExpenseDocState } from '../../data/filters';

/**
 * MUT-2070 (layout C): Expenses' Documents list is supplier documents, each with its state word and Deductible VAT. Pure:
 * the rows, their order and their figures are unit tests. The portal decides no rule: the state and the VAT come from the
 * server's `backing` (MUT-2029) and the bill's own `status`; a row without `backing` (an older API) falls back to the bill's
 * payment state and shows no Deductible VAT.
 */
export type DocumentKind = NonNullable<NonNullable<ExpenseListItem['backing']>['documents'][number]['kind']>;
export type DocumentState = 'TO_PAY' | 'PARTLY_PAID' | 'PAID';

/** Which of a row's documents names it: the one that proves most first, a bill (חשבון עסקה) last of the real ones. */
const KIND_ORDER: readonly DocumentKind[] = ['TAX_INVOICE_RECEIPT', 'TAX_INVOICE', 'RECEIPT', 'CARD_SLIP', 'BILL', 'OTHER'];

export function documentKindOf(documents: ReadonlyArray<{ kind: DocumentKind | null }> | undefined): DocumentKind | null {
  const kinds = (documents ?? []).map((d) => d.kind).filter((k): k is DocumentKind => k !== null);
  return KIND_ORDER.find((k) => kinds.includes(k)) ?? null;
}

export interface DocumentRow {
  key: string;
  /** To pay rows open the bill drawer, Paid rows the expense drawer. */
  source: 'bill' | 'expense';
  id: string;
  kind: DocumentKind | null;
  /** The supplier's document number when the bill carries one. */
  number: string | null;
  supplier: string;
  whatFor: string | null;
  /** The due date of a To pay row, the date of a Paid one. */
  date: string;
  state: DocumentState;
  overdue: boolean;
  daysOverdue: number;
  /** The VAT the owner may claim: the figure when a tax invoice backs it, null → the dash. */
  deductibleVat: string | null;
  currency: Currency;
  amount: string;
  /** What is left of a partly paid bill. */
  left: string | null;
}

export function billRow(bill: Bill): DocumentRow {
  const backed = bill.backing;
  const state: DocumentState = backed?.state ?? (bill.paymentState === 'SETTLED' ? 'PAID' : bill.paymentState === 'PARTIAL' ? 'PARTLY_PAID' : 'TO_PAY');
  return {
    key: `bill-${bill.id}`,
    source: 'bill',
    id: bill.id,
    kind: documentKindOf(backed?.documents),
    number: bill.reference?.trim() || null,
    supplier: bill.vendor,
    whatFor: bill.title,
    date: bill.dueDate,
    state,
    overdue: state !== 'PAID' && bill.overdue,
    daysOverdue: bill.daysOverdue,
    deductibleVat: backed?.vatDeductible && bill.vat ? bill.vat.vat : null,
    currency: bill.currency,
    amount: bill.amount,
    left: state === 'PARTLY_PAID' ? bill.outstanding : null,
  };
}

export function expenseRow(expense: ExpenseListItem): DocumentRow {
  const backed = expense.backing;
  return {
    key: `expense-${expense.id}`,
    source: 'expense',
    id: expense.id,
    kind: documentKindOf(backed?.documents) ?? expense.firstReceipt?.kind ?? null,
    number: null,
    supplier: expense.vendor ?? '—',
    whatFor: expense.title ?? null,
    date: expense.occurredOn,
    state: 'PAID',
    overdue: false,
    daysOverdue: 0,
    deductibleVat: backed?.vatDeductible && expense.vat ? expense.vat.vat : null,
    currency: expense.currency,
    amount: expense.amount,
    left: null,
  };
}

/** All is the To pay rows, then the Paid rows (Basel's refinement A, 2026-12-15); each keeps the server's order. */
export function composeDocumentRows(state: ExpenseDocState, bills: readonly Bill[], expenses: readonly ExpenseListItem[]): DocumentRow[] {
  const toPay = state === 'paid' ? [] : bills.map(billRow);
  const paid = state === 'to-pay' ? [] : expenses.map(expenseRow);
  return [...toPay, ...paid];
}

/** The bucket rows follow the list on All and Paid; the To pay segment has none. */
export function bucketsShown(state: ExpenseDocState): boolean {
  return state !== 'to-pay';
}

/** A Needs receipt row offers To pay when a supplier tax invoice or a bill is filed to it: no proof of payment, a payable. */
export function offersToPay(backing: ExpenseListItem['backing'] | undefined): boolean {
  return Boolean(backing?.documents.some((d) => d.kind === 'TAX_INVOICE' || d.kind === 'BILL'));
}

/**
 * The Needs receipt bucket row's totals, per currency (ADR-004: never summed across them), over every expense waiting for a
 * receipt: the most amount first. Minor units as BigInt, so a large total never passes through a float.
 */
export function needsBucketCurrencies(items: ReadonlyArray<Pick<ExpenseListItem, 'amount' | 'currency'>>): WithoutBucketCurrency[] {
  const totals = new Map<Currency, { minor: bigint; count: number }>();
  for (const item of items) {
    const minor = decimalToMinorString(item.amount.replace(/^-/, ''), item.currency);
    if (minor === null) continue;
    const seen = totals.get(item.currency) ?? { minor: 0n, count: 0 };
    totals.set(item.currency, { minor: seen.minor + BigInt(minor), count: seen.count + 1 });
  }
  return [...totals.entries()]
    .sort((a, b) => (b[1].minor > a[1].minor ? 1 : b[1].minor < a[1].minor ? -1 : 0))
    .map(([currency, { minor, count }]) => ({ currency, totalMinor: String(minor), total: minorStringToDecimal(String(minor), currency), count, categories: [] }));
}

/** The row's first column: the document's kind name and its number when read; Document when the kind is unknown. */
export function documentTitle(row: Pick<DocumentRow, 'kind' | 'number'>, t: (key: string) => string): string {
  const name = row.kind ? t(`hosted.receipts.kind.${row.kind}`) : t('hosted.expenseDocuments.kindUnknown');
  return row.number ? `${name} ${row.number}` : name;
}
