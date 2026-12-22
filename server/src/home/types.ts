import type { CollectionLevel, CollectionStage } from '../collections/records.js';
import type { Currency } from '../money.js';

/**
 * MUT-2043 (epic MUT-2041, ADR-630): the business Home's cards. A card names what is waiting and where to act on it;
 * it never carries an amount (no money on Home, Basel's rule).
 */

/**
 * MUT-2322: `collection_step_due` (a collection step due for a customer in a currency, COLLECTIONS only) ranks right
 * after `overdue_owed`, then MUT-2323's `collection_case_ready` (a collection file ready, owners only); whose card leaves for a customer while that currency has an open collection (no double to-do).
 * MUT-2341: `collection_steps_due`, one card with a row per due step, replaces the per-customer `collection_step_due`
 * (no longer sent; its name stays in the enum one release).
 *
 * Card types in their tie order (plan amendment 2026-12-16: an accountant waiting on the owner ranks right after VAT).
 * `cheque_to_clear` is a cheque given to a supplier; `cheque_received_to_clear` one received from a customer, still in
 * hand or deposited (Basel, /epic-builder 2026-12-16).
 *
 * MUT-2414: `expenses_to_approve`, `month_not_closed` and `clients_no_tax_id` stay last, so the limit cuts them first and
 * they never push out a card that showed before them.
 */
export const HOME_CARD_TYPES = ['vat_period_due', 'accountant_request', 'business_details_missing', 'to_issue', 'overdue_owed', 'collection_step_due', 'collection_steps_due', 'collection_case_ready', 'needs_receipt', 'cheque_to_clear', 'cheque_received_to_clear', 'bill_due', 'books_check', 'expenses_to_approve', 'month_not_closed', 'clients_no_tax_id'] as const;
export type HomeCardType = (typeof HOME_CARD_TYPES)[number];

/** Get-started nudges, in their fixed order; shown only when no other card exists. */
export const HOME_NUDGE_TYPES = ['nudge_business_details', 'nudge_first_document', 'nudge_first_receipt'] as const;
export type HomeNudgeType = (typeof HOME_NUDGE_TYPES)[number];

export type HomeAnyCardType = HomeCardType | HomeNudgeType;

export const HOME_URGENCIES = ['overdue', 'due', 'open', 'nudge'] as const;
export type HomeUrgency = (typeof HOME_URGENCIES)[number];

export const HOME_SUBJECT_KINDS = ['customer', 'document', 'expense', 'cheque', 'bill', 'period', 'entry'] as const;
export type HomeSubjectKind = (typeof HOME_SUBJECT_KINDS)[number];

/** Where a card's action goes, as the phone's deep links name it (MUT-2045 maps each to a screen). */
/**
 * MUT-2323: `customer` opens a customer's page (params `section`: `case` for the collection file, or `details`,
 * MUT-2414). `approvals` is the expense approval queue; `month_close` the close of `month` (MUT-2414).
 */
export const HOME_TARGET_ROUTES = ['vat_period', 'profile_invoicing', 'issue', 'remind', 'needs_receipt', 'cheque', 'bill', 'books_check', 'period_request', 'scan', 'customer', 'approvals', 'month_close'] as const;
export type HomeTargetRoute = (typeof HOME_TARGET_ROUTES)[number];

export interface HomeSubject {
  kind: HomeSubjectKind;
  id?: string;
  /** A customer's, supplier's or accountant's name; a period's key words are the client's. */
  name?: string;
  /** A document or entry number as printed (e.g. "1042", "PR-0007", "CHG-2026-0012"). */
  number?: string;
  /** A cheque's side: received from a customer, or issued to a supplier. */
  direction?: 'received' | 'issued';
}

export interface HomeCard {
  /** Stable for the same thing across reads (type + subject), so the phone can count `home_card_shown` once a day. */
  id: string;
  type: HomeAnyCardType;
  /** 1-based position after ranking. */
  rank: number;
  urgency: HomeUrgency;
  /** The day it is (or was) due, YYYY-MM-DD in the profile's zone. */
  dueOn?: string;
  subject?: HomeSubject;
  /** How many, where the object is plural (expenses needing a receipt, findings, receipts asked). */
  count?: number;
  /** MUT-2341: `collection_steps_due` only: its rows. */
  items?: HomeCollectionStep[];
  target: { route: HomeTargetRoute; params: Record<string, string> };
}

/** MUT-2341: one due step on the Reminders to send card. Never an amount. */
export interface HomeCollectionStep {
  customerId: string;
  name: string;
  currency: Currency;
  stage: CollectionStage;
  dueOn: string;
  level: CollectionLevel;
  /** The stages the level runs, and those already sent: the row's track. */
  stages: CollectionStage[];
  sent: CollectionStage[];
}

/** A card before ranking. */
export type HomeCandidate = Omit<HomeCard, 'rank'>;
