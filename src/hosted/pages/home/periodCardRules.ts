import type { Language } from '../../../lib/i18n/types';
import type { PeriodStatus } from '../../data/periodStatusQueries';
import { vatPeriodWords } from '../client-books/vatPeriodRules';

/**
 * MUT-604 (MUT-601, ux.md §4): which period the Home card shows and in which state. Pure, so each state is a unit test.
 * A period shows once it has ended (until it is confirmed and 30 days have passed) or when it closes within 5 days.
 */
export type PeriodCardState = 'closing' | 'ended' | 'complete' | 'sent' | 'confirmed' | 'asks';
export interface PeriodCardView {
  key: string;
  words: string;
  state: PeriodCardState;
  toFile: number;
  expenses: number;
  withReceipt: number;
  askedCount: number;
  note: string | null;
  /** The filing day (YYYY-MM-DD); null for a yearly period. */
  dueDate: string | null;
  /** The weekday the period closes on (closing state). */
  end: string;
  /** Counts older than 48 hours: say where to look, not how many. */
  stale: boolean;
  /** Send to my accountant / Send as it is is on offer. */
  canSend: boolean;
}

const DAY = 86_400_000;
export const CLOSING_DAYS = 5;
export const CONFIRMED_SHOWN_DAYS = 30;
export const STALE_HOURS = 48;

const dayMs = (date: string) => Date.parse(`${date}T00:00:00Z`);

export function periodCardOf(status: PeriodStatus | null, today: string, now: Date, language: Language): PeriodCardView | null {
  const block = status?.period;
  if (!status || !block) return null;
  const todayMs = dayMs(today);
  const previous = block.previous;
  const current = block.current;
  let picked = null as typeof previous;
  let closing = false;
  if (previous && !(previous.state === 'CONFIRMED' && todayMs - dayMs(previous.end) > CONFIRMED_SHOWN_DAYS * DAY)) picked = previous;
  else if (current && dayMs(current.end) - todayMs <= CLOSING_DAYS * DAY && dayMs(current.end) >= todayMs) {
    picked = current;
    closing = true;
  }
  if (!picked) return null;
  const state: PeriodCardState =
    picked.state === 'MORE_NEEDED' ? 'asks' : picked.state === 'CLIENT_DONE' ? 'sent' : picked.state === 'CONFIRMED' ? 'confirmed' : picked.counts.toFile > 0 ? (closing ? 'closing' : 'ended') : 'complete';
  const stale = now.getTime() - Date.parse(status.countsAsOf) > STALE_HOURS * 3_600_000;
  return {
    key: picked.key,
    words: vatPeriodWords({ kind: picked.kind, year: picked.year, firstMonth: picked.firstMonth, lastMonth: picked.lastMonth }, language),
    state,
    toFile: picked.counts.toFile,
    expenses: picked.counts.expenses,
    withReceipt: picked.counts.withReceipt,
    askedCount: picked.askedCount,
    note: picked.note,
    dueDate: picked.dueDate,
    end: picked.end,
    stale,
    // Done is allowed at any state before the accountant confirms; once sent it stays sent.
    canSend: picked.state !== null && (state === 'ended' || state === 'complete' || state === 'asks') && !closing,
  };
}

/** The rhythm question is on offer: a Business profile with no rhythm, the ask due, nobody chose a rhythm yet. */
export function rhythmAskDue(status: PeriodStatus | null): boolean {
  return !!status?.rhythm && status.rhythm.kind === null && status.rhythm.editable && status.prompts.rhythm.due;
}
