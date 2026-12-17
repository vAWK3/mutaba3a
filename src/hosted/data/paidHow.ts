import type { Expense, HostedProfile } from '../api/client';
import { billsVisible, billsWritable, defaultDueDate, isIsoDate } from './billRules';

/**
 * MUT-1420 (ADR-481): "How was it paid?", pure. The four paid answers an expense keeps as `paidWith`; "Not paid yet" is
 * not an answer an expense keeps but a route: the record becomes a bill. Personal profiles are never asked (Basel,
 * 2026-12-08); a firm profile (no personal type) is asked too; one without bills write (a firm submitter, an accountant) and a device see the paid answers only.
 */
export const PAID_ANSWERS = ['CASH', 'CARD', 'CHEQUE', 'BANK'] as const;
export type PaidAnswer = (typeof PAID_ANSWERS)[number];

/** The value the form holds: a paid answer, or '' for no answer (Later). */
export type PaidFormValue = PaidAnswer | '';

/** MUT-1481: a method the form doesn't offer (OTHER, from the API) shows as no answer, and an edit leaves it as it is. */
export function asPaidAnswer(value: string | null | undefined): PaidFormValue {
  return (PAID_ANSWERS as readonly string[]).includes(value ?? '') ? (value as PaidAnswer) : '';
}

export function paidHowAsked(profile: Pick<HostedProfile, 'type'>): boolean {
  return profile.type !== 'PERSONAL';
}

/** "Not paid yet" is offered where the person may write bills, signed in. */
export function unpaidOffered(profile: Pick<HostedProfile, 'type' | 'access'>, local: boolean, writable: boolean): boolean {
  return paidHowAsked(profile) && billsVisible(profile, local) && billsWritable(profile, writable);
}

/** What `paidWith` becomes on an edit: left out when unchanged, null when cleared. */
export function updatePaidWith(existing: Pick<Expense, 'paidWith'>, value: PaidFormValue): { paidWith?: PaidAnswer | null } {
  const before = asPaidAnswer(existing.paidWith);
  if (value === before) return {};
  return { paidWith: value === '' ? null : value };
}

/** The `answer` of `expense_paid_answered`: the paid answer in lower case, `unpaid`, or `none` when nothing was chosen. */
export type PaidAnswerEvent = 'cash' | 'card' | 'cheque' | 'bank' | 'unpaid' | 'none';
export function paidAnswerEvent(value: PaidFormValue | 'unpaid'): PaidAnswerEvent {
  return value === '' ? 'none' : value === 'unpaid' ? 'unpaid' : (value.toLowerCase() as PaidAnswerEvent);
}

/** make-bill's refusals, by the server's `details.reason`, as the i18n key that words each one. */
export const MAKE_BILL_REFUSALS = ['NOT_A_BUSINESS', 'FROM_STATEMENT', 'LINKED_TO_CUSTOMER', 'MONTH_CLOSED', 'VENDOR_REQUIRED', 'DUE_BEFORE_ISSUE'] as const;
export function makeBillRefusalKey(reason: string | undefined): string {
  return (MAKE_BILL_REFUSALS as readonly string[]).includes(reason ?? '') ? `hosted.paidHow.errors.${reason}` : 'hosted.paidHow.errors.generic';
}

/**
 * The due date a Not paid yet answer saves: the one picked, else the expense's date plus the profile's days. Empty while
 * the expense date is cleared or half typed: the form renders on every keystroke and must not throw (MUTABA3A-WEB-D).
 */
export function effectiveDueOn(picked: string, occurredOn: string, termDays: number): string {
  if (picked) return picked;
  return isIsoDate(occurredOn) && Number.isFinite(termDays) ? defaultDueDate(occurredOn, termDays) : '';
}
