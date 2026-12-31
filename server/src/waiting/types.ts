import type { HomeContext } from '../home/context.js';
import type { ExpenseRecord } from '../repositories/ports.js';
import type { ReviewScope } from '../review/types.js';
import type { VatPeriodKind } from '../vat-periods/types.js';

/**
 * MUT-2542 (epic MUT-2445, ADR-758): Waiting for you, everything that waits on a person, from one registry of sources.
 * The list of sources, who sees each and what is left out: `.claude/designs/portal-navigation/waiting-sources.md`.
 *
 * A source says how many wait and the first few of them, from one read, so a count and its rows never disagree. It adds
 * to the review registry (`review/sources`), which keeps answering `/v1/review*` as it did.
 */

/** The page's filters, in order. VAT and CLIENTS are the accountant's desk's. News is the bell's, never a source here. */
export const WAITING_FILTERS = ['CHECK', 'APPROVE', 'DOCUMENTS', 'PAY', 'MESSAGES', 'VAT', 'CLIENTS'] as const;
export type WaitingFilter = (typeof WAITING_FILTERS)[number];

/** Every source, in the order its group is drawn inside its filter. */
export const WAITING_SOURCES = [
  'review', 'invoice_copy', 'sent_back', 'cheque_intake', 'form_101', 'books_check',
  'expense_approval', 'handover', 'accountant_request', 'budget',
  'document_request', 'vat_period', 'period_request', 'to_issue', 'to_attach', 'quote_changes_asked', 'quote_accepted', 'allocation_hold', 'payroll_hours', 'needs_receipt', 'month_not_closed', 'statements',
  'bill', 'cheque_out', 'cheque_in',
  'conversation', 'inquiry',
  'vat_ready', 'vat_missing',
  'client_invite',
] as const;
export type WaitingSourceId = (typeof WAITING_SOURCES)[number];

/** The one thing to do about an item. */
export const WAITING_ACTIONS = ['CHECK', 'FIX', 'APPROVE', 'OPEN', 'INVOICE', 'ATTACH', 'PAY', 'DEPOSIT', 'ANSWER', 'ASK', 'DECIDE', 'RESEND'] as const;
export type WaitingAction = (typeof WAITING_ACTIONS)[number];

/** What the item is, for the client to open with the screen it already has. `id` is that record's. */
export const WAITING_OPENS = ['REVIEW_ITEM', 'EXPENSE', 'CHEQUE_INTAKE', 'FORM_101', 'BOOKS_CHECK', 'HANDOVER', 'ACCOUNTANT_REQUEST', 'BUDGET', 'VAT_PERIOD', 'DUE_ENTRY', 'DOCUMENT', 'ALLOCATION_HOLD', 'INCOME', 'MONTH', 'BILL', 'CHEQUE', 'THREAD', 'CUSTOMER', 'DOCUMENT_REQUEST', 'PAYROLL_MONTH'] as const;
export type WaitingOpens = (typeof WAITING_OPENS)[number];

export interface WaitingPeriod {
  key: string;
  kind: VatPeriodKind;
  year: number;
  firstMonth: number;
  lastMonth: number;
}

export interface WaitingItem {
  /** `<source>:<the record's id>`: stable across reads, unique on the page. */
  id: string;
  action: WaitingAction;
  opens: { kind: WaitingOpens; id: string; params?: Record<string, string> };
  /** Who or what it is from or about: a customer, a supplier, a person. */
  party: string | null;
  /** A document, cheque or entry number as printed. */
  number: string | null;
  /** Minor units of `currency` (ADR-004), never added to another currency's. */
  amountMinor: string | null;
  currency: string | null;
  /** The day it is, or was, due. */
  dueOn: string | null;
  /** When it started to wait, where the record says. */
  at: string | null;
  /** Someone's own words about it (why an expense was sent back, what the accountant asked for). */
  note: string | null;
  /** How many, where one row stands for several (findings, missing receipts, employees). */
  count: number | null;
  period: WaitingPeriod | null;
  /** On the desk: whose it is. */
  client: { profileId: string; name: string } | null;
}

export interface WaitingFound {
  count: number;
  /** The first ones, at most WAITING_ITEMS. */
  items: WaitingItem[];
  /** MUT-2767: how many of `count` another list on the page already counts; the page's number leaves them out. */
  elsewhere?: number;
}

export interface WaitingSource<Ctx> {
  id: WaitingSourceId;
  filter: WaitingFilter;
  /** Whether this person could have any here at all: their role, the profile's kind and the server's switches. Never a read. */
  open(ctx: Ctx): boolean;
  find(ctx: Ctx): Promise<WaitingFound>;
}

export interface WaitingGroup extends Omit<WaitingFound, 'elsewhere'> {
  source: WaitingSourceId;
  filter: WaitingFilter;
}

export interface WaitingPayload {
  /** `partial`: a source failed or ran late and is named in `failed`; the rest stand. */
  status: 'ok' | 'partial';
  failed: Array<{ source: WaitingSourceId; filter: WaitingFilter }>;
  /** How many things wait. MUT-2767: one that stands in two groups counts once, so it can be less than their counts together. */
  total: number;
  /** Only groups with something waiting. */
  groups: WaitingGroup[];
  generatedAt: string;
}

/** The most rows a group carries; past it the group's own page has the rest. */
export const WAITING_ITEMS = 50;
/** The most a source counts by reading rows. */
export const WAITING_READ = 200;

/** MUT-2767: the most rows a section read carries, of the last year and again of older ones: what one mark takes. */
export const SECTION_ITEMS = 500;
/** MUT-2767: rows dated before today minus this many months are the closed "older" group. */
export const OLDER_MONTHS = 12;

/** Reads two sources need, made once per request and only when asked for. */
export interface ProfileWaitingReads {
  /** Every expense Needs receipt lists. */
  needsReceiptIds(): Promise<string[]>;
  /** The expenses Expenses to approve shows. */
  pendingExpenses(): Promise<ExpenseRecord[]>;
}

/** A profile's facts: Home's, with the review's scope and the switches only this page reads. */
export interface ProfileWaitingContext extends HomeContext {
  /** A business profile (not a person's own). */
  business: boolean;
  reads: ProfileWaitingReads;
  /** Null while REVIEW_INBOX is off. */
  review: ReviewScope | null;
  on: {
    form101: boolean;
    budget: boolean;
    quoteAccept: boolean;
    ownerInvites: boolean;
    conversations: boolean;
    /** Statement income with no invoice counts in Needs receipt: the business issues elsewhere, or not at all. */
    needsInvoices: boolean;
  };
  /** MUT-2817: the caller shows the books steps (`books=1`): statements apart, and Books check without what another step counts. */
  books?: boolean;
}

export const EMPTY: WaitingFound = Object.freeze({ count: 0, items: [] }) as WaitingFound;

/** An item with everything it doesn't say left null. */
export function item(input: Pick<WaitingItem, 'id' | 'action' | 'opens'> & Partial<WaitingItem>): WaitingItem {
  return { party: null, number: null, amountMinor: null, currency: null, dueOn: null, at: null, note: null, count: null, period: null, client: null, ...input };
}

/** What a full read found: the count is its length, the rows its first ones. */
export const found = (items: WaitingItem[]): WaitingFound => ({ count: items.length, items: items.slice(0, WAITING_ITEMS) });
