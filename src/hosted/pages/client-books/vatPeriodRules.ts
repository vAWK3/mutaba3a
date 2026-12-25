import type { Language } from '../../../lib/i18n/types';
import type { Schemas } from '../../api/client';
import { moneyDay, periodLabel, type Month } from './clientBooksRules';

/**
 * MUT-783 (MUT-782, ADR-343): the VAT period rules the desk and the client's home share, pure so each is a unit test.
 * The server sends months, not words: each person reads them in their own language.
 */
export type VatPeriodView = Schemas['VatPeriodView'];
export type VatState = Schemas['VatPeriodState'];
export type VatKind = Schemas['VatPeriodKind'];
export type ClientVat = Schemas['ClientVatPeriodsResponse']['items'][number];

export const VAT_STATES: readonly VatState[] = ['OPEN', 'CLIENT_DONE', 'CONFIRMED', 'MORE_NEEDED'];
/** The order the period select offers: the common one first. */
export const VAT_KINDS: readonly VatKind[] = ['BIMONTHLY', 'MONTHLY', 'YEARLY', 'NONE'];

/** The badge colour per state (DESIGN.md: one colour, one meaning; always with the word and its glyph). */
export const VAT_STATE_VARIANT: Record<VatState, 'neutral' | 'info' | 'success' | 'warning'> = {
  OPEN: 'neutral',
  CLIENT_DONE: 'info',
  CONFIRMED: 'success',
  MORE_NEEDED: 'warning',
};

/** A confirmed period stays on the client's home this long, as a quiet line, then goes. */
export const VAT_CONFIRMED_SHOWN_DAYS = 30;
const DAY_MS = 86_400_000;

const month = (year: number, m: number) => `${year}-${String(m).padStart(2, '0')}`;

/** "Jan – Feb 2026", "Oct 2026", or the year for a yearly period. */
export function vatPeriodWords(period: Pick<VatPeriodView, 'year' | 'firstMonth' | 'lastMonth'> & { kind: string }, language: Language): string {
  if (period.kind === 'YEARLY') return String(period.year);
  return periodLabel(month(period.year, period.firstMonth), month(period.year, period.lastMonth), language);
}

/** MUT-2543: the period's months as a client book's own search. */
export const vatPeriodSearch = (period: Pick<VatPeriodView, 'year' | 'firstMonth' | 'lastMonth'>) => ({ preset: 'custom' as const, from: month(period.year, period.firstMonth) as Month, to: month(period.year, period.lastMonth) as Month });

/** The filing day as "Mar 15" (the language's own order), or null where none is stated (a yearly period). */
export function vatDueWords(due: string | null, language: Language): string | null {
  return due === null ? null : moneyDay(due, language);
}

/** Whether the client's home shows the period: anything not confirmed, and a confirmed one for a month. */
export function clientVatVisible(period: VatPeriodView | null, now: Date): boolean {
  if (period === null) return false;
  if (period.state !== 'CONFIRMED') return true;
  return now.getTime() - Date.parse(period.announcedAt) <= VAT_CONFIRMED_SHOWN_DAYS * DAY_MS;
}

/** The client can say Done on a period that is open, or that the accountant asked more for; never twice. */
export const canSayDone = (state: VatState): boolean => state === 'OPEN' || state === 'MORE_NEEDED';

/** How often the accountant can ask for one period's receipts (the server's limit, ASK_LIMIT). */
export const MAX_ASKS = 2;

/** The accountant can confirm or ask for more on any period not yet confirmed. */
export const canReview = (state: VatState): boolean => state !== 'CONFIRMED';

/** The accountant's three words (desk v2): the four server states fold into what they are waiting on. */
export type DeskVatStatus = 'waiting' | 'sent' | 'filed';
export const DESK_VAT_STATUSES: readonly DeskVatStatus[] = ['waiting', 'sent', 'filed'];
export function deskStatusOf(state: VatState): DeskVatStatus {
  if (state === 'CLIENT_DONE') return 'sent';
  return state === 'CONFIRMED' ? 'filed' : 'waiting';
}

/** MUT-2527: the client's book shows what was handed over first: an older month sent late before the latest period. */
export function toTakeFirst<T extends Pick<ClientVat, 'period' | 'handedOver'>>(item: T): T {
  const late = item.handedOver?.[0];
  return late ? { ...item, period: late } : item;
}

export type VatFilter = 'all' | DeskVatStatus;
export const VAT_FILTERS: readonly VatFilter[] = ['all', ...DESK_VAT_STATUSES];

/** Clients per status (a client with no period counts only under All). */
export function vatFilterCounts(items: readonly ClientVat[]): Record<VatFilter, number> {
  const counts: Record<VatFilter, number> = { all: items.length, waiting: 0, sent: 0, filed: 0 };
  for (const item of items) if (item.period) counts[deskStatusOf(item.period.state)] += 1;
  return counts;
}

export function matchesVatFilter(item: ClientVat | undefined, filter: VatFilter): boolean {
  if (filter === 'all') return true;
  return item?.period ? deskStatusOf(item.period.state) === filter : false;
}

/** How a client files: Monthly, Bi-monthly or Yearly (a client that files nothing shows under All only). */
export type FilingFilter = 'all' | Exclude<VatKind, 'NONE'>;
export const FILING_FILTERS: readonly FilingFilter[] = ['all', 'MONTHLY', 'BIMONTHLY', 'YEARLY'];

export function filingCounts(items: readonly ClientVat[]): Record<FilingFilter, number> {
  const counts: Record<FilingFilter, number> = { all: items.length, MONTHLY: 0, BIMONTHLY: 0, YEARLY: 0 };
  for (const item of items) if (item.kind !== 'NONE') counts[item.kind] += 1;
  return counts;
}

export function matchesFiling(item: ClientVat | undefined, filter: FilingFilter): boolean {
  if (filter === 'all') return true;
  return item?.kind === filter;
}

/** The last period the accountant confirmed as filed ("Jul – Aug 2026"), or the word for none. */
export function lastFiledWords(lastFiled: Pick<VatPeriodView, 'kind' | 'year' | 'firstMonth' | 'lastMonth'> | null | undefined, language: Language, none: string): string {
  return lastFiled ? vatPeriodWords(lastFiled, language) : none;
}

/** Every client that has a period has confirmed it (and there is at least one): the desk is clear. */
export function allVatConfirmed(items: readonly ClientVat[]): boolean {
  const withPeriod = items.filter((item) => item.period !== null);
  return withPeriod.length > 0 && withPeriod.every((item) => item.period!.state === 'CONFIRMED');
}
