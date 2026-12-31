import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type HostedProfile, type Schemas } from '../api/client';
import { todayInZone } from '../format/dates';
import { listedMonths, totalLeft } from '../pages/books/booksRules';
import { useMe } from '../session/me';
import { isSubmitter } from './roleAccess';
import { billingGateOf } from './trialPrompt';
import { useWaitingOn, waitingKey } from './waitingQueries';

/** MUT-2817 (ADR-819): each month's five steps, from one server read. An older server has none: today's pages stay. */
export type BooksMonths = Schemas['BooksMonths'];
export type BooksMonth = Schemas['BooksMonth'];

const STALE_MS = 15_000;

/** Under Waiting for you's key, so whatever re-reads that list (any write that goes through) re-reads the months too. */
export const booksMonthsKey = (profileId: string, year: number) => [...waitingKey(profileId), 'books', year] as const;

export function useBooksYearMonths(profileId: string, year: number, enabled: boolean) {
  return useQuery({ queryKey: booksMonthsKey(profileId, year), queryFn: ({ signal }) => api.booksMonths(profileId, year, signal), enabled, staleTime: STALE_MS, retry: false });
}

export interface Books {
  /** The months listed: the open ones oldest first, then the closed ones. */
  months: BooksMonth[];
  /** Every month read, listed or not. */
  all: BooksMonth[];
  closedThrough: string | null;
  check: BooksMonths['check'];
  /** What is left in the open months, the number beside Books. */
  left: number;
  /** Whether receipts to review and missing receipts are steps of their own, so Books check leaves them out. */
  hasReview: boolean;
  hasNeedsReceipt: boolean;
}

export type BooksState = { status: 'off' } | { status: 'pending' } | { status: 'on'; books: Books };

const OFF: BooksState = { status: 'off' };
const PENDING: BooksState = { status: 'pending' };

/** This year and the one before, so December is still there in January. Null profile: nothing is asked. */
export function useBooksState(profile: HostedProfile | null): BooksState {
  const me = useMe();
  const nav = useWaitingOn();
  const on = nav && profile !== null && !isSubmitter(profile) && billingGateOf(me, profile) !== 'locked';
  const year = new Date(todayInZone(profile?.timezone ?? 'UTC')).getUTCFullYear();
  const current = useBooksYearMonths(profile?.id ?? '', year, on);
  const previous = useBooksYearMonths(profile?.id ?? '', year - 1, on && current.data !== undefined);
  if (!on || current.isError) return OFF;
  if (!current.data || (!previous.data && !previous.isError)) return PENDING;
  const all = [...(previous.data?.months ?? []), ...current.data.months];
  // A server that answers without the months is an older one
  if (!Array.isArray(current.data.months)) return OFF;
  const has = (step: 'review' | 'statements' | 'needsReceipt' | 'booksCheck') => all.some((m) => m.steps[step] !== null);
  if (!has('review') && !has('booksCheck') && !has('needsReceipt')) return OFF;
  const months = listedMonths(current.data.months, previous.data?.months ?? [], current.data.closedThrough);
  return {
    status: 'on',
    books: { months, all, closedThrough: current.data.closedThrough, check: current.data.check, left: totalLeft(months), hasReview: has('review'), hasNeedsReceipt: has('needsReceipt') },
  };
}

export function useBooks(profile: HostedProfile | null): Books | null {
  const state = useBooksState(profile);
  return state.status === 'on' ? state.books : null;
}

/** MUT-2817: the check starts by itself, once, when the list it is on opens and something changed since the last one. */
export function useCheckOnChange(due: boolean, run: () => void) {
  const ran = useRef(false);
  const start = useRef(run);
  useEffect(() => {
    start.current = run;
  });
  useEffect(() => {
    if (!due || ran.current) return;
    ran.current = true;
    start.current();
  }, [due]);
}
