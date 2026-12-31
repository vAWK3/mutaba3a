import type { BooksCheckFinding, BooksCheckSubjects, ReceiptCheck } from '../api/client';
import { rowOf, type Candidate, type Row, type Side } from '../data/booksCheckRules';

/**
 * What a receipt's `checks` mean for its review and its library card (MUT-1053/1054, ux.md §13 layout C). Pure: the
 * server found the match and named the records; this only says which question to ask and which words to show. Nothing
 * here compares a receipt with an expense.
 */

const NO_SUBJECTS: BooksCheckSubjects = { receipts: {}, expenses: {} };
/** The order a receipt is asked about when several findings name it: a match first, then a copy, then a pair. */
const ASKED: ReadonlyArray<'R5' | 'R1' | 'R2'> = ['R5', 'R1', 'R2'];

export type ReviewKind = 'match' | 'copy' | 'pair';

export interface ReviewQuestion {
  kind: ReviewKind;
  findingId: string;
  /** EXACT shows «exact», anything else «possible». */
  exact: boolean;
  row: Row;
  /** match: the expenses it may be, best first (1 to 3). */
  candidates: Candidate[];
  /** copy: the kept file, and its expense when it is filed. */
  original: Side | null;
  originalExpense: Side | null;
  /** pair: the other documents of the payment. */
  others: Side[];
  /** pair: the expense one of them is already filed on; the fix files this one onto it through the server. */
  pairExpenseId: string | null;
  /** pair with nothing filed: Approve on the form files these onto the new expense (`fileWith`). */
  fileWith: string[];
}

export type ReviewMatch =
  | { kind: 'none' }
  /** A free or trial plan: only the kind is known. */
  | { kind: 'teaser'; rule: 'R5' | 'R1' | 'R2' }
  | ({ kind: 'question' } & Omit<ReviewQuestion, 'kind'> & { form: ReviewKind });

const isRule = (rule: string): rule is 'R5' | 'R1' | 'R2' => rule === 'R5' || rule === 'R1' || rule === 'R2';

/** A free or trial plan's check has the rule only: no finding to act on, no records to show. */
export function isCountsOnly(check: ReceiptCheck): boolean {
  return check.findingId === undefined;
}

/** The finding as the report's `rowOf` reads it, rebuilt from what a receipt's check carries. */
function findingOf(check: ReceiptCheck, receiptId: string, subjects: BooksCheckSubjects): BooksCheckFinding {
  const receiptIds = check.receiptIds ?? [receiptId];
  const others = receiptIds.filter((id) => id !== receiptId);
  const filedOther = others.map((id) => subjects.receipts[id]).find((s) => s?.filingStatus === 'FILED' && s.expenseId);
  const actionArgs: BooksCheckFinding['actionArgs'] = {};
  if (check.rule === 'R5') actionArgs.receiptId = receiptId;
  if (check.rule === 'R1') Object.assign(actionArgs, { keepReceiptId: others[0] ?? '', deleteReceiptIds: [receiptId] });
  if (check.rule === 'R2') Object.assign(actionArgs, { receiptIds: [receiptId, ...others], expenseId: filedOther?.expenseId ?? null });
  return {
    id: check.findingId ?? '',
    // The receipt's check carries neither, and a review never reads them.
    subjectKey: '',
    step: 'BOOKS_CHECK',
    rule: check.rule,
    confidence: check.confidence ?? 'SUGGESTED',
    action: check.action ?? 'REVIEW',
    actionArgs,
    receiptIds,
    expenseIds: [],
    candidates: check.candidates ?? [],
    subjectOn: null,
    status: 'OPEN',
  };
}

function questionOf(check: ReceiptCheck, receiptId: string): ReviewQuestion | null {
  const subjects = check.subjects ?? NO_SUBJECTS;
  const finding = findingOf(check, receiptId, subjects);
  const row = rowOf(finding, subjects);
  const base = { findingId: finding.id, exact: row.exact, row, candidates: row.candidates, original: null, originalExpense: null, others: [], pairExpenseId: null, fileWith: [] };
  if (check.rule === 'R5') return row.candidates.length > 0 ? { ...base, kind: 'match' } : null;
  if (check.rule === 'R1') {
    // The kept file shows no question; only the copy does.
    if (check.role === 'original') return null;
    const original = row.sides.find((s) => s.role === 'original') ?? null;
    const expenseId = original ? subjects.receipts[original.id]?.expenseId : null;
    const expense = expenseId ? subjects.expenses[expenseId] : undefined;
    const originalExpense: Side | null = expense ? { role: 'expense', of: 'expense', id: expense.id, vendor: expense.vendorName, amountMinor: expense.amountMinor, currency: expense.currency, date: expense.occurredOn, found: true } : null;
    return { ...base, kind: 'copy', original, originalExpense };
  }
  const others = row.sides.filter((s) => s.of === 'receipt' && s.id !== receiptId);
  const pairExpenseId = typeof finding.actionArgs.expenseId === 'string' ? finding.actionArgs.expenseId : null;
  const fileWith = pairExpenseId ? [] : others.filter((s) => subjects.receipts[s.id]?.filingStatus !== 'FILED').map((s) => s.id);
  return { ...base, kind: 'pair', others, pairExpenseId, fileWith };
}

/** The one question a receipt under review asks, or what a free plan sees instead, or nothing (R3, expense-side rules, no check). */
export function reviewMatchOf(receiptId: string, checks: readonly ReceiptCheck[] | undefined): ReviewMatch {
  const relevant = (checks ?? []).filter((c) => isRule(c.rule));
  for (const rule of ASKED) {
    for (const check of relevant.filter((c) => c.rule === rule)) {
      if (isCountsOnly(check)) return { kind: 'teaser', rule };
      const question = questionOf(check, receiptId);
      if (question) {
        const { kind: form, ...rest } = question;
        return { kind: 'question', form, ...rest };
      }
    }
  }
  return { kind: 'none' };
}

/** What a library card's chip says: the key under `hosted.booksCheck.lib.*`, and its tone. */
export interface LibraryFlag {
  key: 'exact' | 'possible' | 'copy' | 'samePayment' | 'starterMatch' | 'starterCopy' | 'starterPair';
  tone: 'exact' | 'possible' | 'copy' | 'pair' | 'paid';
}

const STARTER_KEY = { R5: 'starterMatch', R1: 'starterCopy', R2: 'starterPair' } as const;

/** The chip on a library card for a receipt's checks; null for no flag. A kept original and a filed receipt carry none. */
export function libraryFlagOf(receiptId: string, checks: readonly ReceiptCheck[] | undefined): LibraryFlag | null {
  const match = reviewMatchOf(receiptId, checks);
  if (match.kind === 'teaser') return { key: STARTER_KEY[match.rule], tone: 'paid' };
  if (match.kind !== 'question') return null;
  if (match.form === 'copy') return { key: 'copy', tone: 'copy' };
  if (match.form === 'pair') return { key: 'samePayment', tone: 'pair' };
  return match.exact ? { key: 'exact', tone: 'exact' } : { key: 'possible', tone: 'possible' };
}
