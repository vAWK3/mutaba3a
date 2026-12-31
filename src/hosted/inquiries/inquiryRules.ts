import type { BooksCheckFinding, Schemas } from '../api/client';
import type { ClientDocument } from '../pages/client-books/clientDocumentsRules';

/** MUT-1564 / MUT-2439 (epic MUT-1561, ADR-747; layout A, on the record): questions about one record. Pure. */
export type InquiryReason = Schemas['InquiryReason'];
export type InquirySubjectType = Schemas['InquirySubjectType'];
export type OpenInquiry = Schemas['OpenInquiry'];
export type InquiryThread = Schemas['ThreadDetail'];
export type Inquiry = Schemas['Inquiry'];

export interface InquirySubject {
  type: InquirySubjectType;
  id: string;
}
/** What the chips and the words follow: an expense (with a file or not), or income. */
export interface SubjectFacts {
  expense: boolean;
  hasFile: boolean;
}

/** The chips of one record; a category is an expense's only. */
export const reasonsFor = ({ expense }: SubjectFacts): InquiryReason[] => (expense ? ['missing_receipt', 'unclear_amount', 'wrong_category', 'unknown_counterparty'] : ['missing_receipt', 'unclear_amount', 'unknown_counterparty']);

/** The chip's words: `hosted.inquiry.reason.*`. */
export function reasonKey(reason: InquiryReason, { expense, hasFile }: SubjectFacts): string {
  if (reason === 'missing_receipt') return `hosted.inquiry.reason.${!expense ? 'missingDocument' : hasFile ? 'unclearReceipt' : 'missingReceipt'}`;
  if (reason === 'unknown_counterparty') return `hosted.inquiry.reason.${expense ? 'whoSupplier' : 'whoCustomer'}`;
  return `hosted.inquiry.reason.${reason === 'unclear_amount' ? 'unclearAmount' : 'category'}`;
}

/** The analytics reason: one chip, several, or a line only. */
export const reasonEvent = (reasons: readonly InquiryReason[]): string => (reasons.length === 0 ? 'none' : reasons.length === 1 ? reasons[0]! : 'several');

/** What a gallery document's question is about: a receipt's expense, or the document; null for a receipt on no expense. */
export function subjectOfDocument(doc: ClientDocument): InquirySubject | null {
  if (doc.kind === 'issued') return { type: 'issued_document', id: doc.item.id };
  if (doc.kind === 'external') return { type: 'external_invoice', id: doc.item.id };
  return doc.item.expenseId ? { type: 'expense', id: doc.item.expenseId } : null;
}

/** The owner's address of a record that has a drawer or a page; null: the question opens on its own. */
export function ownerRecordOf(profileId: string, subject: InquirySubject): { to: string; search: Record<string, string> } | null {
  if (subject.type === 'expense') return { to: `/p/${profileId}/expenses`, search: { expense: subject.id } };
  if (subject.type === 'income_entry') return { to: `/p/${profileId}/payments`, search: { payment: subject.id } };
  if (subject.type === 'issued_document') return { to: `/p/${profileId}/documents/issued/${subject.id}`, search: {} };
  return null;
}

/** The accountant's: a writing office opens an expense in its own drawer, through the same key. */
export function bookRecordOf(profileId: string, subject: InquirySubject): { to: string; search: Record<string, string> } | null {
  const to = `/client-books/${profileId}`;
  if (subject.type === 'expense') return { to, search: { entry: subject.id } };
  if (subject.type === 'issued_document') return { to, search: { layout: 'gallery', doc: `issued:${subject.id}` } };
  if (subject.type === 'external_invoice') return { to, search: { layout: 'gallery', doc: `external:${subject.id}` } };
  return null;
}

/**
 * MUT-2440: the reason a Books check finding suggests; null = none chosen (the accountant picks). Every rule is listed, so
 * a new one does not compile until someone decides.
 */
const RULE_REASON: Record<BooksCheckFinding['rule'], InquiryReason | null> = {
  R1: null, R2: null, R3: null, R4: 'missing_receipt', R5: null, R6: null, R7: null, R8: null, R9: null, R10: null, R11: null, R12: 'missing_receipt', R13: 'missing_receipt',
  R14: null, R15: null, R16: null, R17: 'missing_receipt', R18: null, R19: null, R20: null, R21: null, R22: null, R23: null, R24: null, R25: null, R26: null, R27: null,
};
const FIELD_REASON: Readonly<Record<string, InquiryReason>> = { category: 'wrong_category', categoryId: 'wrong_category', vendor: 'unknown_counterparty', vendorId: 'unknown_counterparty', amount: 'unclear_amount', currency: 'unclear_amount' };

/** The one expense a finding is about, and the chip its rule suggests; null for a finding about several records or none the accountant can read. */
export function questionOfFinding(finding: Pick<BooksCheckFinding, 'rule' | 'actionArgs'>, sides: ReadonlyArray<{ of: string; id: string; found: boolean }>): { subject: InquirySubject; reason: InquiryReason | null } | null {
  const expenses = sides.filter((side) => side.of === 'expense' && side.found);
  if (expenses.length !== 1 || sides.length !== 1) return null;
  const field = (finding.actionArgs as { field?: unknown }).field;
  return { subject: { type: 'expense', id: expenses[0]!.id }, reason: (finding.rule === 'R7' && typeof field === 'string' ? FIELD_REASON[field] : undefined) ?? RULE_REASON[finding.rule] };
}
