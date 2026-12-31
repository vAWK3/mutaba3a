import type { DeskWaitingFilterKey, WaitingFilterKey } from '../../data/filters';
import type { Waiting, WaitingGroup, WaitingItem, WaitingSource } from '../../data/waitingQueries';

/** MUT-2542: Waiting for you's pure rules: its filters, where each row opens, its group's own page, and the next one. */

export type AnyFilterKey = WaitingFilterKey | DeskWaitingFilterKey;
export const filterKeyOf = (filter: WaitingGroup['filter']): AnyFilterKey => filter.toLowerCase() as AnyFilterKey;

export interface FilterChip<K extends string = AnyFilterKey> {
  key: K | 'all';
  /** Absent where a filter has no count (All, News) or its reading failed. */
  count?: number;
}

/** The chips: All, then every filter with something in it. An empty one is left out, except the open one and one that failed to load. */
export function chipsOf<K extends AnyFilterKey>(data: Waiting | null | undefined, keys: readonly K[], open: K | undefined, news = false): FilterChip<K>[] {
  const chips: FilterChip<K>[] = [{ key: 'all' }];
  for (const key of keys) {
    if (key === 'news') {
      if (news || open === key) chips.push({ key });
      continue;
    }
    const groups = (data?.groups ?? []).filter((group) => filterKeyOf(group.filter) === key);
    const failed = (data?.failed ?? []).some((source) => filterKeyOf(source.filter) === key);
    const count = groups.reduce((sum, group) => sum + group.count, 0);
    if (count === 0 && open !== key && !failed) continue;
    chips.push({ key, ...(data && !(failed && count === 0) ? { count } : {}) });
  }
  return chips;
}

export const groupsOf = (data: Waiting, filter: AnyFilterKey | undefined): WaitingGroup[] => data.groups.filter((group) => !filter || filterKeyOf(group.filter) === filter);

/** Where a row goes: `here` opens over the list, `overlay` is one of the shell's own drawers, `page` leaves (Back returns to the filter). */
export type Door = { at: 'here' } | { at: 'overlay'; search: Record<string, string> } | { at: 'page'; to: string; search?: Record<string, string> };

/** Drawn as its own part of the page (To review's rows, the approval queue, the period card), so its row under All opens the filter on it. */
export const OWN_PART: ReadonlySet<WaitingSource> = new Set(['review', 'invoice_copy', 'expense_approval', 'vat_period', 'period_request']);

/** `books` (MUT-2817): the profile has the months, so a month still open is opened on its own page. */
export function doorOf(source: WaitingSource, item: WaitingItem, profileId: string, books = false): Door {
  const base = `/p/${profileId}`;
  const params = item.opens.params ?? {};
  switch (source) {
    case 'books_check':
      return { at: 'page', to: `${base}/check` };
    case 'handover':
      return { at: 'page', to: `/p/${profileId}/firm` };
    case 'accountant_request':
      return { at: 'overlay', search: { request: item.opens.id } };
    case 'document_request':
      return { at: 'overlay', search: { asked: item.opens.id } };
    case 'budget':
      return { at: 'page', to: `${base}/budget` };
    case 'quote_changes_asked':
    case 'quote_accepted':
      return { at: 'page', to: `${base}/documents/issued/${item.opens.id}` };
    case 'allocation_hold':
      return { at: 'page', to: `${base}/documents/to-issue` };
    case 'needs_receipt':
      // An expense takes its receipt in its own drawer; money in takes its invoice on Needs receipt
      return item.opens.kind === 'EXPENSE' ? { at: 'here' } : { at: 'page', to: `${base}/expenses/needs-receipt` };
    case 'month_not_closed':
      return { at: 'page', to: books ? `${base}/books/${item.opens.id}` : `${base}/firm/close` };
    case 'statements':
      return { at: 'page', to: `${base}/expenses/statements/${item.opens.id.replace(/^statement:/, '')}` };
    case 'conversation':
      return { at: 'overlay', search: { thread: item.opens.id } };
    case 'inquiry':
      return { at: 'overlay', search: { inquiry: item.opens.id } };
    case 'to_issue':
      return params.entry ? { at: 'here' } : { at: 'page', to: `${base}/documents/to-issue` };
    default:
      return { at: 'here' };
  }
}

/** The accountant's: the client's book, conversation or period, where the desk already does it. */
export function deskDoorOf(source: WaitingSource, item: WaitingItem): Door {
  const client = item.client?.profileId ?? '';
  switch (source) {
    case 'conversation':
      return { at: 'overlay', search: { talk: client } };
    case 'inquiry':
      return { at: 'page', to: `/client-books/${client}`, search: { inquiry: item.opens.id } };
    // MUT-2543: the period is in the client's book, beside its entries; a missing one opens on asking for it
    case 'vat_ready':
      return { at: 'page', to: `/client-books/${client}` };
    case 'vat_missing':
      return { at: 'page', to: `/client-books/${client}`, search: { panel: 'ask' } };
    // MUT-2576: the client's Payroll on the month that arrived
    case 'payroll_hours':
      return { at: 'page', to: `/client-books/${client}`, search: { view: 'payroll', month: item.opens.id } };
    // MUT-2694: the request, over the client's Documents
    case 'document_request':
      return { at: 'page', to: `/client-books/${client}`, search: { view: 'documents', docRequest: item.opens.id } };
    case 'allocation_hold':
      return { at: 'page', to: `/client-books/${client}` };
    case 'client_invite':
      return { at: 'page', to: '/client-books', search: { customer: item.opens.id } };
    default:
      return { at: 'here' };
  }
}

/** The page a group has of its own, with its bulk actions and every row past the first fifty. */
export function groupPageOf(source: WaitingSource, profileId: string): { to: string; search?: Record<string, string> } | null {
  const base = `/p/${profileId}`;
  switch (source) {
    case 'to_issue':
    case 'to_attach':
    case 'allocation_hold':
      return { to: `${base}/documents/to-issue` };
    case 'needs_receipt':
      return { to: `${base}/expenses/needs-receipt` };
    case 'bill':
      return { to: `${base}/expenses/bills` };
    case 'cheque_in':
      return { to: `${base}/cheques` };
    case 'cheque_out':
      return { to: `${base}/cheques`, search: { list: 'to' } };
    case 'conversation':
      return { to: base, search: { talks: profileId } };
    default:
      return null;
  }
}

/** ---------- Finishing one offers the next ---------- */

export interface Opened {
  /** The profile's id, or `desk`. */
  scope: string;
  source: WaitingSource;
  id: string;
  /** How many the group held, and the rows to offer after this one, nearest first. */
  count: number;
  after: string[];
  at: number;
}

export function openedOf(scope: string, group: WaitingGroup, id: string, now: number): Opened {
  const index = group.items.findIndex((item) => item.id === id);
  const after = [...group.items.slice(index + 1), ...group.items.slice(0, Math.max(index, 0))].map((item) => item.id);
  return { scope, source: group.source, id, count: group.count, after, at: now };
}

export interface Offer {
  source: WaitingSource;
  next: WaitingItem | null;
}

/** The item opened last, once a newer reading no longer holds it: done, with the next of its kind (null: that was the last). */
export function offerOf(opened: Opened | null, scope: string, data: Waiting | null | undefined, readAt: number): Offer | null {
  if (!opened || opened.scope !== scope || !data || readAt <= opened.at) return null;
  if (data.failed.some((f) => f.source === opened.source)) return null;
  const group = data.groups.find((g) => g.source === opened.source);
  if (!group) return { source: opened.source, next: null };
  if (group.items.some((item) => item.id === opened.id)) return null;
  // Past the first fifty a row can slip out of the reading without being finished
  if (group.count > group.items.length && group.count >= opened.count) return null;
  return { source: opened.source, next: opened.after.map((id) => group.items.find((item) => item.id === id)).find(Boolean) ?? group.items[0] ?? null };
}
