import { invoicingOn } from '../issuing/invoicing-on.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import type { InquiryLabel, InquirySubject } from './records.js';

/**
 * MUT-1563 (ADR-747 d2): the records an accountant can ask about, read beneath the guard with the accountant's own limits:
 * an expense with no receipt only on a writing grant (ADR-258, ADR-512 d5: `accountantExpenseView`), issued documents and
 * invoices issued elsewhere only where the owner has invoicing. What they cannot read they cannot ask about (null: 404).
 */
export interface InquirySubjectDeps {
  store: LedgerStore;
  /** ACCOUNTANT_WRITE: a writing grant reads every expense. */
  accountantWrite: boolean;
  invoicingForAll: boolean;
  malafatFirmIssuing: boolean;
}

const nameIn = (customer: unknown): string | null => {
  const name = customer && typeof customer === 'object' ? (customer as { name?: unknown }).name : null;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
};

/** The record as the accountant reads it now, for the thread's snapshot; null when they cannot read it. */
export async function accountantSubject(deps: InquirySubjectDeps, organization: Organization, accountantUserId: string, subject: InquirySubject): Promise<InquiryLabel | null> {
  const { store } = deps;
  if (subject.type === 'expense') {
    const writes = deps.accountantWrite && ((await store.accountantGrants.findActive(accountantUserId, organization.id)) ?? (await store.accountantGrants.findActiveViaOffice(accountantUserId, organization.id))?.grant ?? null)?.canWrite === true;
    const expense = await store.expenses.getById(organization.id, subject.id, writes ? {} : { withReceipt: true });
    if (!expense) return null;
    const hasFile = ((await store.expenseReceipts.countReadyByExpenseIds([organization.id], [expense.id])).get(expense.id) ?? 0) > 0;
    return { kind: 'expense', date: expense.occurredOn, party: expense.vendor ?? expense.title, number: null, hasFile };
  }
  if (subject.type === 'income_entry') {
    const payment = await store.payments.getById(organization.id, subject.id);
    if (!payment || payment.status !== 'POSTED') return null;
    const customer = payment.customerId ? await store.customers.getById(organization.id, payment.customerId) : null;
    return { kind: 'income', date: payment.receivedOn, party: customer?.name ?? null, number: null, hasFile: false };
  }
  if (!(await invoicingOn(store, organization, deps.invoicingForAll, deps.malafatFirmIssuing))) return null;
  if (subject.type === 'issued_document') {
    const document = await store.issuing.getById(organization.id, subject.id);
    return document ? { kind: document.docType, date: document.documentDate, party: nameIn(document.customer), number: String(document.number), hasFile: true } : null;
  }
  const external = await store.issuing.getExternal(organization.id, subject.id);
  return external && !external.removedAt ? { kind: 'income', date: external.documentDate, party: null, number: external.number, hasFile: true } : null;
}

/** Whether the record is still there (either side's list and thread: «حُذف» when not). */
export async function subjectExists(store: LedgerStore, organizationId: string, subject: InquirySubject): Promise<boolean> {
  if (subject.type === 'expense') return (await store.expenses.getById(organizationId, subject.id)) !== null;
  if (subject.type === 'income_entry') return (await store.payments.getById(organizationId, subject.id))?.status === 'POSTED';
  if (subject.type === 'issued_document') return (await store.issuing.getById(organizationId, subject.id)) !== null;
  const external = await store.issuing.getExternal(organizationId, subject.id);
  return external !== null && !external.removedAt;
}
