import type { HostedProfile, StatementListItem } from '../../api/client';
import { isSubmitter } from '../../data/roleAccess';
import { usePortalNav } from '../../session/features';
import { attentionOf, issuedOf } from './statementList';

/** MUT-2550: who has the Statements place, its address and its filters. Pure but for the hook. */

/** The portal_nav switch, for everyone who has statements (the server refuses a firm's submitter). Business and personal. */
export function useStatementsPlace(profile: Pick<HostedProfile, 'role'>): boolean {
  return usePortalNav() && !isSubmitter(profile);
}

/** A statement's page: in the place, or where it was before. */
export const statementPath = (profileId: string, readId: string, place: boolean) => `/p/${profileId}${place ? '' : '/expenses'}/statements/${readId}`;
export const statementsPath = (profileId: string, place: boolean) => `/p/${profileId}${place ? '' : '/expenses'}/statements`;

export type StatementsTab = 'to-match' | 'matched';
export type StatementKindFilter = 'bank' | 'card';

export interface StatementsSearch {
  tab?: StatementsTab;
  kind?: StatementKindFilter;
  /** `accountKey` of one account. */
  account?: string;
  /** YYYY-MM. */
  month?: string;
  q?: string;
  /** Add statement is open (the + menu's way in). */
  add?: true;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function parseStatements(raw: Record<string, unknown>): StatementsSearch {
  const q = typeof raw.q === 'string' && raw.q !== '' ? raw.q : typeof raw.q === 'number' ? String(raw.q) : undefined;
  return {
    ...(raw.tab === 'to-match' || raw.tab === 'matched' ? { tab: raw.tab } : {}),
    ...(raw.kind === 'bank' || raw.kind === 'card' ? { kind: raw.kind } : {}),
    ...(typeof raw.account === 'string' && raw.account !== '' ? { account: raw.account } : {}),
    ...(typeof raw.month === 'string' && MONTH.test(raw.month) ? { month: raw.month } : {}),
    ...(q ? { q } : {}),
    ...(raw.add === true || raw.add === 1 || raw.add === '1' ? { add: true as const } : {}),
  };
}

/** A statement's card or bank account, by the kind and last digits the reader found; null where it found none. */
export function accountKey(item: Pick<StatementListItem, 'kind' | 'accountTail'>): string | null {
  return item.kind && item.accountTail ? `${item.kind}-${item.accountTail}` : null;
}

/** The month a statement is filed under: its period's end, else the day it is dated. */
export const monthOf = (item: StatementListItem): string => (item.periodTo ?? issuedOf(item)).slice(0, 7);

/**
 * Rows still without a record: none of an unconfirmed statement's rows is in the books yet (Confirm writes them all),
 * and a confirmed statement has none left. Null while it is read or when it couldn't be.
 */
export function toMatchOf(item: StatementListItem): number | null {
  if (item.status === 'CONFIRMED') return 0;
  const attention = attentionOf(item);
  return attention === 'review' ? (item.rows ?? 0) : null;
}

const inTab = (item: StatementListItem, tab: StatementsTab | undefined) => {
  if (!tab) return true;
  return tab === 'matched' ? item.status === 'CONFIRMED' : (toMatchOf(item) ?? 0) > 0;
};

/** `textOf` is what the list shows of a statement (account, month, total), in the person's language. */
export function filterStatements(items: readonly StatementListItem[], search: StatementsSearch, textOf: (item: StatementListItem) => string): StatementListItem[] {
  const needle = search.q?.trim().toLocaleLowerCase();
  return items.filter(
    (item) =>
      inTab(item, search.tab) &&
      (!search.kind || item.kind === search.kind) &&
      (!search.account || accountKey(item) === search.account) &&
      (!search.month || monthOf(item) === search.month) &&
      (!needle || textOf(item).toLocaleLowerCase().includes(needle)),
  );
}

export const totalToMatch = (items: readonly StatementListItem[]): number => items.reduce((sum, item) => sum + (toMatchOf(item) ?? 0), 0);
