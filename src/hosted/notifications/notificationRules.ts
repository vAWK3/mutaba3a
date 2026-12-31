import type { Schemas } from '../api/client';
import { profilePagePath } from '../shell/youRoutes';

/**
 * MUT-2084 (epic MUT-2041): the bell's list, as `GET /v1/me/notifications` sends it (MUT-2083). Pure rules: which kind
 * a row is, where it leads and what it says. No text of a message ever arrives. An amount arrives only in `money`,
 * which the server decides per reader (MUT-2619, ADR-790); this file only picks the sentence.
 */
export type NotificationItem = Schemas['NotificationItem'];
export type NotificationKind = NotificationItem['kind'];

/** Where a row leads: an overlay over the current page, or a page on the row's own profile. */
export type NotificationDestination =
  | { kind: 'request'; requestId: string }
  | { kind: 'page'; to: string; search?: Record<string, string> }
  | null;

/** The reminders the server pushes, worded as the push (ADR-531); an unknown kind from a newer server has no sentence. */
const REMINDER_KINDS = ['receipts_ready', 'receipts_asked', 'period_ready', 'accountant_accepted', 'quote_accepted', 'quote_changes_asked', 'business_paper_expiring', 'budget_ready', 'approvals_waiting', 'expense_decided', 'member_joined', 'period_taken', 'invoices_arrived', 'money_received', 'document_request', 'document_sent_back', 'payroll_hours_filed', 'document_request_answered'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export const isReminderKind = (value: string | null): value is ReminderKind => REMINDER_KINDS.includes(value as ReminderKind);

/**
 * MUT-2542: with Waiting for you (`waiting`), a row opens the thing itself: the conversation, the question's record, the
 * receipts to check, the period asked about. Without it every row goes where it went.
 */
export function destinationOf(item: NotificationItem, waiting = false): NotificationDestination {
  const { target } = item;
  const profileId = target.profileId ?? item.profileId;
  // MUT-2606: "Receipts read" opens that receipt; several of a batch (and a deleted one) open the list of them.
  if (item.reminderKind === 'receipts_ready' && profileId) {
    if (target.receiptId) return { kind: 'page', to: `/p/${profileId}/expenses/receipts/${target.receiptId}` };
    if (!waiting) return { kind: 'page', to: `/p/${profileId}/expenses/receipts` };
  }
  if (waiting && profileId) {
    if (target.type === 'thread' && target.threadId) return { kind: 'page', to: `/p/${profileId}`, search: item.kind === 'inquiry' ? { inquiry: target.threadId } : { thread: target.threadId } };
    if (target.type === 'receipts') return { kind: 'page', to: `/p/${profileId}/waiting`, search: { filter: item.reminderKind === 'receipts_asked' ? 'documents' : 'check' } };
    // MUT-2519: a taken period asks for nothing: it opens the business, below.
    if (target.type === 'period' && item.reminderKind !== 'period_taken') return item.reminderKind === 'period_ready' ? { kind: 'page', to: '/client-books', search: { vat: profileId } } : { kind: 'page', to: `/p/${profileId}/waiting`, search: { filter: 'documents' } };
  }
  switch (target.type) {
    case 'request':
      return target.requestId ? { kind: 'request', requestId: target.requestId } : null;
    case 'thread':
      // The client's conversations on that profile (`?talks=`), over its home
      return profileId ? { kind: 'page', to: `/p/${profileId}`, search: { talks: profileId } } : null;
    case 'receipts':
      return profileId ? { kind: 'page', to: `/p/${profileId}/expenses` } : null;
    case 'period':
      // A client's period sent to the accountant opens that client's book; an accountant's ask opens the client's home
      if (item.reminderKind === 'period_ready') return profileId ? { kind: 'page', to: `/client-books/${profileId}` } : null;
      return profileId ? { kind: 'page', to: `/p/${profileId}` } : null;
    case 'accountant':
      return profileId ? { kind: 'page', to: `/p/${profileId}` } : null;
    // MUT-2010, MUT-2214: a quote accepted on its link opens that quote.
    // MUT-2572: one the customer asked to change, too.
    case 'document':
    case 'quote':
      if (!profileId) return null;
      return { kind: 'page', to: target.documentId ? `/p/${profileId}/documents/issued/${target.documentId}` : `/p/${profileId}/documents` };
    // MUT-1515: a budget waiting for the owner's approval.
    case 'budget':
      return profileId ? { kind: 'page', to: `/p/${profileId}/budget` } : null;
    // MUT-2525: what waits for approval (the queue's route hands over to Waiting for you when that is on).
    case 'expense_queue':
      return profileId ? { kind: 'page', to: `/p/${profileId}/expenses/approve` } : null;
    // MUT-2525: the decided expense, with its reason there; several approved open the list.
    case 'expense':
      if (!profileId) return null;
      return { kind: 'page', to: `/p/${profileId}/expenses`, ...(target.expenseId ? { search: { expense: target.expenseId } } : {}) };
    // MUT-2619: money someone else recorded opens that payment.
    case 'payment':
      return profileId ? { kind: 'page', to: `/p/${profileId}/owed`, search: { view: 'received', ...(target.paymentId ? { payment: target.paymentId } : {}) } } : null;
    // MUT-2687: what an accountant's office asked for, over the profile's page.
    case 'document_request':
      return profileId && target.requestId ? { kind: 'page', to: `/p/${profileId}`, search: { asked: target.requestId } } : null;
    // MUT-2576: the Payroll of the client whose month of hours arrived, on that month.
    case 'payroll':
      return profileId ? { kind: 'page', to: `/client-books/${profileId}`, search: { view: 'payroll', ...(target.month ? { month: target.month } : {}) } } : null;
    // MUT-2696: the request the accountant made, over the client's Documents.
    case 'client_document_request':
      return profileId && target.requestId ? { kind: 'page', to: `/client-books/${profileId}`, search: { view: 'documents', docRequest: target.requestId } } : null;
    // MUT-2528: the business's settings, where its owners and members are listed.
    case 'people':
      return profileId ? { kind: 'page', to: profilePagePath(profileId, profileId) } : null;
    // MUT-2012: a business paper about to expire opens the profile's Business papers section (MUT-2224).
    case 'business_papers':
      return profileId ? { kind: 'page', to: profilePagePath(profileId, profileId, 'papers') } : null;
  }
}

/** MUT-2542: News holds what needs no answer; the rest of the bell's rows are waiting items under their own filter. */
const NEWS_KINDS: ReadonlySet<string> = new Set(['accountant_accepted', 'business_paper_expiring', 'member_joined', 'period_taken', 'money_received']);
export const isNews = (item: NotificationItem, profileId: string): boolean => item.kind === 'reminder' && (NEWS_KINDS.has(item.reminderKind ?? '') || item.decision === 'APPROVED') && (item.target.profileId ?? item.profileId) === profileId;

const MONEY_WORDS = { SPENT: 'spent', BILL: 'bill', CREDIT: 'credit', TO_CHECK: 'toCheck', AWAITING_APPROVAL: 'awaiting', APPROVED: 'approved', RETURNED: 'returned', RECEIVED: 'received' } as const;

/**
 * MUT-2619: the sentence a row's `money` asks for, under `hosted.notifications.money`. Without an amount only a
 * reading still to check has one; any other row keeps its plain title (null). The phone follows the same table.
 */
export function moneyTitleKey(money: NonNullable<NotificationItem['money']>): string | null {
  const word = MONEY_WORDS[money.headline];
  if (!word) return null;
  const hasAmount = money.amountMinor !== null && money.currency !== null;
  if (hasAmount) return `hosted.notifications.money.${word}.${money.party ? 'full' : 'amount'}`;
  return money.headline === 'TO_CHECK' ? `hosted.notifications.money.toCheck.${money.party ? 'party' : 'bare'}` : null;
}

/** The `kind` the contract's `bell_item_opened` carries (the row's own kind, never its text). */
export const eventKindOf = (item: NotificationItem): NotificationKind => item.kind;
