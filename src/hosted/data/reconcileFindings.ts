import type { BooksCheckRule, ReviewItem } from '../api/client';
import type { Language } from '../../lib/i18n/types';
import { getLocale } from '../../lib/i18n/core';

/**
 * MUT-2117 (epic MUT-1402, Basel's pick A, refined): the reconciliation findings of a To review item (MUT-1804), pure.
 * A finding sits under the field it concerns; at most three lines, the rest are «+N». Findings carry ids and field values
 * only (AC8): the account's words come from the profile's payment accounts, the month from the expense's own date.
 */

export type ReviewFinding = NonNullable<ReviewItem['findings']>[number];
export type FindingSlot = 'paidWith' | 'amount' | 'cheque';

/** Lines shown on one item before «+N» (ux §3). */
export const MAX_LINES = 3;

const SLOT_OF_RULE: Partial<Record<BooksCheckRule, FindingSlot>> = { R20: 'paidWith', R18: 'amount', R19: 'amount', R13: 'cheque', R21: 'cheque' };
/** The order the slots draw in the drawer: Paid with, Amount, then the cheque block. */
export const SLOTS: readonly FindingSlot[] = ['amount', 'paidWith', 'cheque'];

export const slotOf = (rule: BooksCheckRule): FindingSlot | null => SLOT_OF_RULE[rule] ?? null;

/** `books_check_finding_*` and `review_suggestion_shown` carry the rule in lower case. */
export const ruleEvent = (rule: BooksCheckRule): string => rule.toLowerCase();

const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** What R20 would set: the account (and the method, when the method is what disagrees). */
export function r20Target(args: ReviewFinding['actionArgs']): { accountId: string | null; method: string | null } {
  const field = str(args.field);
  if (field === 'paymentAccountId') return { accountId: str(args.value), method: null };
  return { accountId: str(args.paymentAccountId), method: str(args.value) };
}

export interface FindingLines {
  shown: ReviewFinding[];
  /** How many more there are (the «+N»). */
  more: number;
}

/** The findings the item can draw: a known slot, not hidden by a fix or Ignore this visit; the first three, the rest as a count. */
export function linesOf(findings: readonly ReviewFinding[] | undefined, hidden: ReadonlySet<string> = new Set()): FindingLines {
  const drawable = (findings ?? []).filter((f) => slotOf(f.rule) !== null && !hidden.has(f.id));
  return { shown: drawable.slice(0, MAX_LINES), more: Math.max(0, drawable.length - MAX_LINES) };
}

export const lineCount = (findings: readonly ReviewFinding[] | undefined): number => linesOf(findings).shown.length + linesOf(findings).more;

export function inSlot(shown: readonly ReviewFinding[], slot: FindingSlot): ReviewFinding[] {
  return shown.filter((f) => slotOf(f.rule) === slot);
}

/** «تشرين الثاني»: the statement's month by its name only, in the language's own (Levantine) calendar words. */
export function monthName(date: string, language: Language): string {
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', timeZone: 'UTC' }).format(new Date(`${date.slice(0, 7)}-01T00:00:00Z`));
}

/** What a fix on this rule does: R20 is applied here; the rest open the statement or the cheque (nothing to apply, MUT-1804). */
export type FindingFix = { type: 'apply' } | { type: 'statement'; readId: string | null } | { type: 'cheque' };

export function fixOf(finding: ReviewFinding): FindingFix {
  switch (finding.rule) {
    case 'R20':
      return { type: 'apply' };
    case 'R13':
      return { type: 'cheque' };
    default:
      return { type: 'statement', readId: str(finding.actionArgs.readId) };
  }
}

/** "Card ··4821" for a card (never its label: AC8); a bank account reads its label, else the kind's word. */
export function accountWordOf(account: { kind: string; label: string | null; tail: string }, words: { card: string; bank: string }): string {
  return account.kind === 'CARD' ? `${words.card} ··${account.tail}` : account.label?.trim() || words.bank;
}

/** R20 and R19 read an account's words: only then is the profile's account list asked for. */
export const shownNeedsAccounts = (findings: readonly ReviewFinding[] | undefined): boolean => (findings ?? []).some((f) => f.rule === 'R20' || f.rule === 'R19');
