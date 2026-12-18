import type { BooksCheckSubjects } from '../../api/client';
import { rowOf, type Row } from '../../data/booksCheckRules';

/**
 * MUT-2091 (epic MUT-2086): what the Books check page needs when a record changes from its drawer or leaves an R2
 * group. Event values are closed lists only (never an amount, a supplier or an id).
 */

export type ChangedField = 'amount' | 'currency' | 'date' | 'supplier' | 'category' | 'paid_how' | 'other';

const FIELD_OF: Readonly<Record<string, ChangedField>> = {
  amount: 'amount',
  currency: 'currency',
  occurredOn: 'date',
  vendor: 'supplier',
  vendorId: 'supplier',
  categoryId: 'category',
  paidWith: 'paid_how',
  paymentAccountId: 'paid_how',
};

/** The one field an edit changed, `several` when more than one kind changed, `none` when Save changed nothing. */
export function changedFieldsEvent(keys: readonly string[]): ChangedField | 'several' | 'none' {
  const fields = new Set(keys.map((key) => FIELD_OF[key] ?? 'other'));
  // Amount and currency are one change (the API takes a currency only with its amount, ADR-096).
  if (fields.has('amount') && fields.has('currency')) fields.delete('amount');
  if (fields.size === 0) return 'none';
  return fields.size === 1 ? [...fields][0]! : 'several';
}

/** How many receipts an R2 group keeps after one was taken out. */
export function removedLeftBucket(left: number): 'one' | 'two' | 'three_plus' {
  return left <= 1 ? 'one' : left === 2 ? 'two' : 'three_plus';
}

/** The R2 row as drawn and applied without the receipts taken out of it: its sides, cause and next step follow. */
export function removedRow(row: Row, excluded: readonly string[], subjects: BooksCheckSubjects | undefined): Row {
  if (row.finding.rule !== 'R2' || excluded.length === 0) return row;
  const keep = (ids: unknown) => (Array.isArray(ids) ? ids.filter((id) => !excluded.includes(id as string)) : ids);
  const finding = { ...row.finding, receiptIds: row.finding.receiptIds.filter((id) => !excluded.includes(id)), actionArgs: { ...row.finding.actionArgs, receiptIds: keep(row.finding.actionArgs.receiptIds) } };
  return { ...rowOf(finding, subjects), finding: row.finding };
}
