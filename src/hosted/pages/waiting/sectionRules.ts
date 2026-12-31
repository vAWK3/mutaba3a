import type { Waiting, WaitingGroup, WaitingItem, WaitingSection, WaitingSource } from '../../data/waitingQueries';
import { groupsOf, type AnyFilterKey } from './waitingRules';

/** MUT-2767: Waiting for you as a list of sections beside the open one: their order, which one is open, and what can be marked together. */

/** What has a day on it or a person waiting comes first, then what to approve and check, then documents; Books check looks back, so it is last. */
export const SECTION_ORDER: readonly WaitingSource[] = [
  'vat_period', 'period_request', 'bill', 'cheque_in', 'cheque_out', 'accountant_request', 'handover', 'conversation', 'inquiry', 'document_request', 'quote_changes_asked',
  'vat_ready', 'vat_missing', 'payroll_hours', 'allocation_hold',
  'expense_approval', 'budget', 'cheque_intake', 'review', 'statements', 'invoice_copy', 'sent_back', 'form_101',
  'quote_accepted', 'to_issue', 'to_attach', 'needs_receipt', 'month_not_closed', 'client_invite',
  'books_check',
];
const PLACE = new Map(SECTION_ORDER.map((source, i) => [source, i]));
const placeOf = (source: WaitingSource) => PLACE.get(source) ?? SECTION_ORDER.length;

/** MUT-2817: the books' five steps as sections, in step order. */
export const BOOK_SOURCES: readonly WaitingSource[] = ['review', 'statements', 'needs_receipt', 'books_check', 'month_not_closed'];

/** The book sections together, in step order, after what has a date or a person waiting and before the documents to issue. */
export function withBooksTogether(sections: readonly WaitingGroup[]): WaitingGroup[] {
  const books = BOOK_SOURCES.flatMap((source) => sections.filter((s) => s.source === source));
  const rest = sections.filter((s) => !BOOK_SOURCES.includes(s.source));
  const at = rest.findIndex((s) => placeOf(s.source) >= placeOf('to_issue'));
  return at < 0 ? [...rest, ...books] : [...rest.slice(0, at), ...books, ...rest.slice(at)];
}

/** Two groups one part of the page draws together: invoice copies are rows of To review, an accountant's ask is on the period's card. */
const JOINS: Partial<Record<WaitingSource, WaitingSource>> = { invoice_copy: 'review', period_request: 'vat_period' };

export function sectionsOf(data: Waiting, filter: AnyFilterKey | undefined): WaitingGroup[] {
  const sections: WaitingGroup[] = [];
  for (const group of [...groupsOf(data, filter)].sort((a, b) => placeOf(a.source) - placeOf(b.source))) {
    const with_ = JOINS[group.source];
    const at = sections.findIndex((s) => s.source === with_);
    const host = sections[at];
    if (host) sections[at] = { ...host, count: host.count + group.count, items: [...host.items, ...group.items] };
    else sections.push(group);
  }
  return sections;
}

/** To issue and To attach are one list with two names, so a link to either opens the one there is. */
const ALSO: Partial<Record<WaitingSource, WaitingSource>> = { to_issue: 'to_attach', to_attach: 'to_issue', ...JOINS };

/** The open section: the one asked for, else the one holding the open item, else the first. */
export function openSection(sections: readonly WaitingGroup[], wanted: string | undefined, itemKey: string | undefined): WaitingGroup | undefined {
  const named = (source: string | undefined) => (source ? sections.find((s) => s.source === source) : undefined);
  return named(wanted) ?? named(ALSO[wanted as WaitingSource]) ?? (itemKey ? (sections.find((s) => s.items.some((i) => i.id === itemKey)) ?? named(itemKey.split(':')[0])) : undefined) ?? sections[0];
}

/** ---------- Marking several at once ---------- */

/** The sections read whole, whose rows are ticked. */
export type MarkSource = WaitingSection['source'];
export const isMarkSource = (source: WaitingSource | undefined): source is MarkSource => source === 'to_issue' || source === 'to_attach' || source === 'needs_receipt';

/** The most one mark takes (the server's limit). */
export const MARK_MAX = 500;
/** Without receipt on more than this asks for the number first; Not for invoice on ticked rows always does. */
export const ASK_ABOVE = 20;

/** What the mark goes on: the expense, or the income entry (two rows of one lump sum are one entry). Null for a repeat date and statement income, which take none. */
export function markKeyOf(item: WaitingItem): string | null {
  if (item.opens.kind === 'EXPENSE') return item.opens.id;
  const entry = item.opens.params?.entry;
  return item.opens.kind === 'DUE_ENTRY' && (entry === 'owed' || entry === 'received') ? `${entry}:${item.opens.id}` : null;
}
export const keysOf = (items: readonly WaitingItem[]): string[] => [...new Set(items.flatMap((item) => markKeyOf(item) ?? []))];

export function dueRefOf(key: string): { kind: 'owed' | 'received'; id: string } {
  const [kind, id] = key.split(':') as ['owed' | 'received', string];
  return { kind, id };
}

/** Ticking a whole list adds up to the most one mark takes. */
export const withKeys = (selected: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> => new Set([...new Set([...selected, ...keys])].slice(0, MARK_MAX));

export function withoutKeys(section: WaitingSection, keys: ReadonlySet<string>): WaitingSection {
  const stays = (item: WaitingItem) => !keys.has(markKeyOf(item) ?? '');
  const items = section.items.filter(stays);
  const older = section.older.items.filter(stays);
  const gone = section.items.length - items.length;
  const goneOlder = section.older.items.length - older.length;
  return { ...section, count: section.count - gone - goneOlder, items, older: { ...section.older, count: section.older.count - goneOlder, items: older } };
}

/** The row the keyboard goes on from once `key` leaves: the next one down, else the one above. */
export function neighbourOf(items: readonly WaitingItem[], key: string): string | null {
  const keys = keysOf(items);
  const at = keys.indexOf(key);
  return keys[at + 1] ?? keys[at - 1] ?? null;
}
