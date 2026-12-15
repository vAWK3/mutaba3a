import type { Currency, IssuedDocumentListItem } from '../../api/client';
import type { IncomeDocState } from '../../data/filters';
import { statusOf, type ChipKey } from './issuedStatus';

/**
 * MUT-2030 (layout C): Income's Documents list is the issued documents that stand for an amount (`billing=true`, MUT-2069),
 * each with its state word. Pure: the rows and their words are unit tests. The portal decides no rule: the document's
 * settlement comes from the server (the Owed's paid and credited money), `statusOf` only names it. One row shows its state
 * word, or a chip when something is wrong (Overdue) or due today (Due), never both.
 */
export type IncomeRowWord = Extract<ChipKey, 'UNPAID' | 'PARTLY_PAID' | 'PAID' | 'CANCELLED' | 'CANCELLED_BY_CREDIT_NOTE' | 'CREDIT_NOTE'>;

export interface IncomeDocumentRow {
  id: string;
  docType: IssuedDocumentListItem['docType'];
  /** The document's number as shown (PR-0007 for a transaction invoice). */
  number: string;
  /** The receipts that paid it, shown inside its row, oldest first. */
  paidBy: { docType: IssuedDocumentListItem['docType']; number: string }[];
  client: string;
  date: string;
  /** The word of a calm row; a chip row carries `chip` as well, and its word is not drawn. */
  word: IncomeRowWord;
  chip: { kind: 'overdue'; days: number } | { kind: 'due' } | null;
  currency: Currency;
  amount: string;
  /** What is left of a partly collected document. */
  left: string | null;
}

export function incomeRow(doc: IssuedDocumentListItem, today: string): IncomeDocumentRow {
  const status = statusOf(doc, today);
  const key = status.chip.key;
  const owing = status.owed !== null;
  const chip: IncomeDocumentRow['chip'] = key === 'OVERDUE' ? { kind: 'overdue', days: status.chip.days ?? 1 } : owing && doc.dueDate === today ? { kind: 'due' } : null;
  const word: IncomeRowWord = key === 'OVERDUE' ? (doc.settlement === 'PARTLY_PAID' ? 'PARTLY_PAID' : 'UNPAID') : (key as IncomeRowWord);
  return {
    id: doc.id,
    docType: doc.docType,
    number: doc.displayNumber ?? String(doc.number),
    paidBy: (doc.paidBy ?? []).map((p) => ({ docType: p.docType, number: p.displayNumber })),
    client: typeof doc.customer.name === 'string' ? doc.customer.name : '',
    date: doc.documentDate,
    word,
    chip,
    currency: doc.currency as Currency,
    amount: doc.gross,
    left: word === 'PARTLY_PAID' && status.owed ? status.owed.amount : null,
  };
}

/** The server filter a segment names: To collect is open and partly paid (overdue or not), Collected is paid; All has none. */
export function serverStateOf(state: IncomeDocState): 'unpaid' | 'paid' | undefined {
  return state === 'to-collect' ? 'unpaid' : state === 'collected' ? 'paid' : undefined;
}

/** The bucket rows (To issue, Without document) hold money with no document, so they follow the list on All only. */
export function incomeBucketsShown(state: IncomeDocState): boolean {
  return state === 'all';
}
