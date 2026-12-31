import type { OfficeNews } from '../document-requests/records.js';

/**
 * MUT-2083 (epic MUT-2041, ADR-631): the bell's list, one person-level stream of what is new. A source yields items;
 * `merge.ts` orders and caps them. An item carries no message text and no document body. An amount travels only in
 * `money`, worked out per reader at read time (MUT-2619, ADR-790; never stored, never pushed). A dot, not a count.
 */
export type NotificationKind = 'message' | 'inquiry' | 'request' | 'reminder';

/** Where a tap on the item goes; the client maps `type` to its screen. */
export interface NotificationTarget {
  type: 'thread' | 'request' | 'receipts' | 'period' | 'accountant' | 'document' | 'business_papers' | 'budget' | 'quote' | 'expense' | 'expense_queue' | 'people' | 'payment' | 'document_request' | 'payroll' | 'client_document_request';
  threadId?: string;
  requestId?: string;
  profileId?: string;
  periodKey?: string;
  /** MUT-2010: the document a `quote_accepted` row opens. */
  documentId?: string;
  /** MUT-2525: the one expense an `expense_decided` row opens; none when it stands for several. */
  expenseId?: string;
  /** MUT-2606: the one receipt a `receipts_ready` row opens; none when several of its batch wait, or it was deleted. */
  receiptId?: string;
  /** MUT-2606: the receipt of a `receipts_ready` row was deleted. */
  deleted?: boolean;
  /** MUT-2619: the payment a `money_received` row opens. */
  paymentId?: string;
  /** MUT-2575: the month (YYYY-MM) of the client's Payroll a `payroll_hours_filed` row opens. */
  month?: string;
}

/** MUT-2619: what a row's title says about money. The server picks the headline; a client only words and formats it. */
export interface NotificationMoney {
  headline: 'SPENT' | 'BILL' | 'CREDIT' | 'TO_CHECK' | 'AWAITING_APPROVAL' | 'APPROVED' | 'RETURNED' | 'RECEIVED';
  /** Minor units as a decimal string; null when nothing may be, or can safely be, stated. */
  amountMinor: string | null;
  currency: string | null;
  /** The supplier or who paid. */
  party: string | null;
}

export interface NotificationItem {
  /** `<kind>:<sourceId>`: `message:<threadId>`, `inquiry:<threadId>`, `request:<requestId>`, `reminder:<eventId>`. */
  id: string;
  kind: NotificationKind;
  /** For `reminder`: the server push it came from (ADR-531), so the client words it. */
  reminderKind: 'receipts_ready' | 'receipts_asked' | 'period_ready' | 'accountant_accepted' | 'quote_accepted' | 'quote_changes_asked' | 'business_paper_expiring' | 'budget_ready' | 'approvals_waiting' | 'expense_decided' | 'member_joined' | 'period_taken' | 'invoices_arrived' | 'money_received' | 'document_request' | 'document_sent_back' | 'payroll_hours_filed' | 'document_request_answered' | null;
  profileId: string | null;
  profileName: string | null;
  /** A person's name (the accountant's, for accountant_accepted too: MUT-2084) or a period key; never an amount. */
  subject: string | null;
  /** MUT-2525: how many expenses (`approvals_waiting`, `expense_decided`), MUT-2523: how many invoices (`invoices_arrived`), MUT-2619: how many receipts read together (2 or more); absent on every other row. */
  count?: number;
  /** MUT-2525: what was decided (`expense_decided`); absent on every other row. */
  decision?: 'APPROVED' | 'REJECTED';
  /** MUT-2696: how the client answered (`document_request_answered`); absent on every other row. */
  answer?: OfficeNews;
  /** MUT-2619: the money the title names; absent: a plain title. */
  money?: NotificationMoney;
  at: string;
  read: boolean;
  target: NotificationTarget;
}

/** How far back the bell looks, and the most it lists. */
export const NOTIFICATION_WINDOW_DAYS = 30;
export const NOTIFICATION_LIMIT = 50;
