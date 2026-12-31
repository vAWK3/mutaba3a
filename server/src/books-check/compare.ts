import { isDownloadable } from '../attachments/rules.js';
import type { BooksCheckExpenseSubjectRow, BooksCheckFindingRecord, BooksCheckReceiptSubjectRow, LedgerStore } from '../repositories/ports.js';
import { receiptFieldsOf } from './snapshot.js';
import { documentKindOf, subjectIdsOf } from './subjects.js';

/**
 * MUT-2819: what the side-by-side comparison draws of one finding: both records, what each says, whose pictures are whose,
 * and why a detail is locked. An R7 amount finding compares an expense with its receipt, R6 two expenses, R2 two
 * documents of one payment. Every other finding has none.
 */

export type LockReason = 'POSTED_BY_BILL' | 'PERIOD_CLOSED' | 'MATCHED_TO_STATEMENT';
export type CompareRole = 'expense' | 'receipt' | 'original' | 'copy' | 'invoice' | 'document';

export interface CompareSide {
  /** The expense's or the receipt's id: what `amountFrom`, `dateFrom` and `supplierFrom` name. */
  id: string;
  role: CompareRole;
  amountMinor: string | null;
  currency: string | null;
  date: string | null;
  supplier: string | null;
  note: string | null;
  vatMinor: string | null;
  pictureIds: string[];
}

export interface Comparison {
  /** The expense that changes; null when saving records a new one. */
  expenseId: string | null;
  sides: CompareSide[];
  pictures: Array<{ id: string; mimeType: 'application/pdf' | 'image/jpeg' | 'image/png'; hasPreview: boolean }>;
  locks: { amount: LockReason | null; date: LockReason | null; supplier: LockReason | null };
  /** Why the whole step cannot be saved (the pictures cannot move, or the second expense cannot go); null when it can. */
  blocked: LockReason | null;
}

export type ComparedKind = 'expense-receipt' | 'two-expenses' | 'two-documents';

export function comparedKindOf(finding: Pick<BooksCheckFindingRecord, 'rule' | 'subjectKey' | 'action'>): ComparedKind | null {
  if (finding.rule === 'R7' && finding.subjectKey.startsWith('R7:amount:')) return 'expense-receipt';
  if (finding.rule === 'R6' && finding.action === 'DELETE_EXTRA') return 'two-expenses';
  if (finding.rule === 'R2' && finding.action === 'FILE_TOGETHER') return 'two-documents';
  return null;
}

type ExpenseRow = BooksCheckExpenseSubjectRow;
type ReceiptRow = BooksCheckReceiptSubjectRow;

export const matchedToStatement = (e: { statementConfirmId?: string | null; statementLinkConfirmId?: string | null }): boolean => Boolean(e.statementConfirmId ?? e.statementLinkConfirmId);

const posted = (e: ExpenseRow) => e.billId !== null && e.billPaymentId !== null;
const closed = (e: ExpenseRow, through: string | null) => through !== null && e.occurredOn.slice(0, 7) <= through;
const lockOfAll = (e: ExpenseRow, through: string | null): LockReason | null => (posted(e) ? 'POSTED_BY_BILL' : closed(e, through) ? 'PERIOD_CLOSED' : null);

function expenseSide(e: ExpenseRow, role: CompareRole): CompareSide {
  return { id: e.id, role, amountMinor: e.amountMinor.toString(), currency: e.currency, date: e.occurredOn, supplier: e.vendor, note: e.notes, vatMinor: e.vatMinor === null ? null : e.vatMinor.toString(), pictureIds: e.pictures.map((p) => p.id) };
}

function receiptSide(r: ReceiptRow, role: CompareRole): CompareSide {
  const f = receiptFieldsOf(r);
  return { id: r.id, role, amountMinor: f.totalMinor === null ? null : f.totalMinor.toString(), currency: f.currency, date: f.date, supplier: f.vendorName, note: null, vatMinor: f.vatMinor === null ? null : f.vatMinor.toString(), pictureIds: [r.id] };
}

type PictureRow = ExpenseRow['pictures'][number];
const picture = (p: PictureRow, scanning: boolean): Comparison['pictures'][number] => ({
  id: p.id,
  mimeType: p.mimeType as Comparison['pictures'][number]['mimeType'],
  hasPreview: isDownloadable(p.scanStatus ? { status: p.status, scanStatus: p.scanStatus } : { status: p.status }, scanning),
});

const ROLE_ORDER: Record<string, number> = { invoice: 0, document: 1, receipt: 2 };

function compareOne(finding: BooksCheckFindingRecord, expenses: ReadonlyMap<string, ExpenseRow>, receipts: ReadonlyMap<string, ReceiptRow>, through: string | null, scanning: boolean): Comparison | null {
  const kind = comparedKindOf(finding);
  if (!kind) return null;
  const open: Comparison['locks'] = { amount: null, date: null, supplier: null };
  const locksOf = (e: ExpenseRow): Comparison['locks'] => {
    const all = lockOfAll(e, through);
    return { amount: all ?? (matchedToStatement(e) ? 'MATCHED_TO_STATEMENT' : null), date: all, supplier: all };
  };
  if (kind === 'expense-receipt') {
    const e = expenses.get(finding.refs.expenseIds[0] ?? '');
    const r = receipts.get(finding.refs.receiptIds[0] ?? '');
    if (!e || !r) return null;
    return { expenseId: e.id, sides: [{ ...expenseSide(e, 'expense'), pictureIds: [] }, receiptSide(r, 'receipt')], pictures: e.pictures.map((p) => picture(p, scanning)), locks: locksOf(e), blocked: lockOfAll(e, through) };
  }
  if (kind === 'two-expenses') {
    const first = expenses.get(String(finding.actionArgs.keepExpenseId));
    const second = expenses.get(String(finding.actionArgs.deleteExpenseId));
    if (!first || !second) return null;
    const blocked = lockOfAll(first, through) ?? lockOfAll(second, through) ?? (matchedToStatement(second) ? 'MATCHED_TO_STATEMENT' : null);
    return { expenseId: first.id, sides: [expenseSide(first, 'original'), expenseSide(second, 'copy')], pictures: [...first.pictures, ...second.pictures].map((p) => picture(p, scanning)), locks: locksOf(first), blocked };
  }
  const documents = finding.refs.receiptIds.flatMap((id) => receipts.get(id) ?? []);
  const targetId = typeof finding.actionArgs.expenseId === 'string' ? finding.actionArgs.expenseId : null;
  const target = targetId ? expenses.get(targetId) : undefined;
  if (documents.length < 2 || (targetId && !target)) return null;
  const sides = documents
    .map((r) => receiptSide(r, documentKindOf(r.filename, receiptFieldsOf(r).documentNumber, r.documentKind ?? null) ?? 'document'))
    .sort((a, b) => ROLE_ORDER[a.role]! - ROLE_ORDER[b.role]!);
  return {
    expenseId: targetId,
    sides,
    pictures: sides.map((s) => picture(documents.find((r) => r.id === s.id)!, scanning)),
    locks: target ? locksOf(target) : open,
    blocked: target && closed(target, through) ? 'PERIOD_CLOSED' : null,
  };
}

/** The comparisons of these findings, from one store read. */
export async function loadComparisons(store: Pick<LedgerStore, 'booksCheck'>, organization: { id: string; closedThroughMonth?: string | null }, findings: readonly BooksCheckFindingRecord[], scanning: boolean): Promise<Map<string, Comparison>> {
  const compared = findings.filter((f) => comparedKindOf(f));
  const out = new Map<string, Comparison>();
  if (compared.length === 0) return out;
  const { receiptIds, expenseIds } = subjectIdsOf(compared);
  const rows = await store.booksCheck.subjects(organization.id, receiptIds, expenseIds);
  const expenses = new Map(rows.expenses.map((e) => [e.id, e]));
  const receipts = new Map(rows.receipts.map((r) => [r.id, r]));
  for (const f of compared) {
    const comparison = compareOne(f, expenses, receipts, organization.closedThroughMonth ?? null, scanning);
    if (comparison) out.set(f.id, comparison);
  }
  return out;
}
