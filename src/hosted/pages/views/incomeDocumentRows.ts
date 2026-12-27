import type { OpenInquiry } from '../../inquiries/inquiryRules';
import { buyerName } from '../../data/buyerName';
import type { Currency, IssuedDocumentListItem, UndocumentedAmount } from '../../api/client';
import type { IncomeDocState } from '../../data/filters';
import { daysOverdue, statusOf, type ChipKey } from './issuedStatus';

/**
 * MUT-2030 (layout C): Income's Documents list is the issued documents that stand for an amount (`billing=true`, MUT-2069),
 * each with its state word. Pure: the rows and their words are unit tests. The portal decides no rule: the document's
 * settlement comes from the server (the Owed's paid and credited money), `statusOf` only names it. One row shows its state
 * word, or a chip when something is wrong (Overdue) or due today (Due), never both.
 */
export type IncomeRowWord = Extract<ChipKey, 'UNPAID' | 'PARTLY_PAID' | 'PAID' | 'CANCELLED' | 'CANCELLED_BY_CREDIT_NOTE' | 'CREDIT_NOTE'> | 'WRITTEN_OFF';

export interface IncomeDocumentRow {
  id: string;
  /** Null on an entry no document stands for (`entry`). */
  docType: IssuedDocumentListItem['docType'] | null;
  /** MUT-2387: an Owed or Received no document stands for, with its one mark. */
  entry?: { source: UndocumentedAmount['source']; mark: UndocumentedAmount['mark']; title: string | null };
  /** The document's number as shown (PR-0007 for a transaction invoice). */
  number: string;
  /** The receipts that paid it, shown inside its row, oldest first. */
  paidBy: { docType: IssuedDocumentListItem['docType']; number: string }[];
  client: string;
  date: string;
  /** MUT-1793: the due date, printed or from the payment terms; null when it has none. */
  due: string | null;
  /** The word of a calm row; a chip row carries `chip` as well, and its word is not drawn. */
  word: IncomeRowWord;
  chip: { kind: 'overdue'; days: number } | { kind: 'due' } | null;
  currency: Currency;
  amount: string;
  /** What is left of a partly collected document. */
  left: string | null;
  /** MUT-2439: the accountant's open question about it. */
  question?: OpenInquiry | undefined;
}

export function incomeRow(doc: IssuedDocumentListItem, today: string, walkInLabel = ''): IncomeDocumentRow {
  const status = statusOf(doc, today);
  const key = status.chip.key;
  const owing = status.owed !== null;
  const chip: IncomeDocumentRow['chip'] = key === 'OVERDUE' ? { kind: 'overdue', days: status.chip.days ?? 1 } : owing && doc.dueDate === today ? { kind: 'due' } : null;
  const word: IncomeRowWord = key === 'OVERDUE' ? (doc.settlement === 'PARTLY_PAID' ? 'PARTLY_PAID' : 'UNPAID') : (key as IncomeRowWord);
  return {
    question: doc.openInquiry,
    id: doc.id,
    docType: doc.docType,
    number: doc.displayNumber ?? String(doc.number),
    paidBy: (doc.paidBy ?? []).map((p) => ({ docType: p.docType, number: p.displayNumber })),
    client: buyerName(doc, walkInLabel),
    date: doc.documentDate,
    due: doc.dueDate,
    word,
    chip,
    currency: doc.currency as Currency,
    amount: doc.gross,
    left: word === 'PARTLY_PAID' && status.owed ? status.owed.amount : null,
  };
}

const ENTRY_WORD: Record<UndocumentedAmount['state'], IncomeRowWord> = { TO_COLLECT: 'UNPAID', PARTLY_COLLECTED: 'PARTLY_PAID', COLLECTED: 'PAID', WRITTEN_OFF: 'WRITTEN_OFF' };

/** MUT-2387: an amount with no document, in the list's own words; Overdue and Due are chips, as on a document. */
export function entryRow(entry: UndocumentedAmount, today: string, noClient: string): IncomeDocumentRow {
  const word = ENTRY_WORD[entry.state];
  const owing = entry.state !== 'COLLECTED' && entry.state !== 'WRITTEN_OFF';
  const chip: IncomeDocumentRow['chip'] =
    owing && entry.overdue ? { kind: 'overdue', days: entry.dueDate ? daysOverdue(entry.dueDate, today) : 1 } : owing && entry.dueDate === today ? { kind: 'due' } : null;
  return {
    id: entry.id,
    docType: null,
    entry: { source: entry.source, mark: entry.mark, title: entry.title },
    number: entry.number,
    paidBy: [],
    client: entry.client ?? noClient,
    date: entry.date,
    due: entry.dueDate,
    word,
    chip,
    currency: entry.currency,
    amount: entry.amount,
    left: word === 'PARTLY_PAID' ? entry.left : null,
  };
}

/** MUT-1793: a narrow row's one date: what is still to collect says when it is due, the rest the document's date. */
export function incomeNarrowDue(row: Pick<IncomeDocumentRow, 'word' | 'due'>): string | null {
  return row.word === 'UNPAID' || row.word === 'PARTLY_PAID' ? row.due : null;
}

/** The server filter a segment names: To collect is open and partly paid (overdue or not), Collected is paid; All has none. */
export function serverStateOf(state: IncomeDocState): 'unpaid' | 'paid' | undefined {
  return state === 'to-collect' ? 'unpaid' : state === 'collected' ? 'paid' : undefined;
}

/** The bucket rows (To issue, Without document) hold money with no document, so they follow the list on All only. */
export function incomeBucketsShown(state: IncomeDocState): boolean {
  return state === 'all';
}
