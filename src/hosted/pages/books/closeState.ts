import type { HostedProfile } from '../../api/client';
import type { BooksMonth } from '../../data/booksMonths';
import { useMonthClose } from '../../data/closeQueries';
import { useOnline } from '../../data/useOnline';
import { useWriteGate } from '../../session/me';

/** OWNER and BOOKKEEPER close (the server's rule); a business with no team is its owner's. */
export function useMayClose(profile: HostedProfile) {
  const { writable } = useWriteGate();
  return writable && (profile.role === 'OWNER' || profile.role === 'BOOKKEEPER' || (!profile.role && profile.owned !== false));
}

/**
 * Whether Close can be pressed on this month, and what stops it: expenses waiting for approval in the months the next
 * close takes (the server refuses it). Before the first close a month earlier than that may be taken too.
 */
export function useCloseState(profile: HostedProfile, month: BooksMonth) {
  const online = useOnline();
  const may = useMayClose(profile);
  const view = useMonthClose(profile.id, may && month.closable, true);
  const waiting = view.data && view.data.next === month.month ? view.data.pending.count : 0;
  return { may: may && month.closable, ready: online && view.data !== undefined && waiting === 0, waiting };
}
