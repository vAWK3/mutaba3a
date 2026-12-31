import { useWaitingOn, type WaitingSource } from '../../data/waitingQueries';
import type { WaitingFilterKey } from '../../data/filters';

/** The lists that wait, by the end of today's address: the filter and the section each is. Books check and Month close are one thing to do each, so they still open themselves. */
const PLACE_OF: Record<string, { filter: WaitingFilterKey; section: WaitingSource }> = {
  '/review': { filter: 'check', section: 'review' },
  '/expenses/approve': { filter: 'approve', section: 'expense_approval' },
  '/documents/to-issue': { filter: 'documents', section: 'to_issue' },
  '/expenses/needs-receipt': { filter: 'documents', section: 'needs_receipt' },
  '/expenses/bills': { filter: 'pay', section: 'bill' },
};

export interface LinkTarget {
  to: string;
  search?: Record<string, string | true> | undefined;
}

/** MUT-2542: a Home card or line that led to one waiting list opens Waiting for you on the right filter; every other address, and everyone without the sidebar, keeps its own. */
export function waitingDoor({ to, search }: LinkTarget): LinkTarget {
  const [, profileId, rest] = /^\/p\/([^/]+)(\/.+)$/.exec(to) ?? [];
  const place = rest ? PLACE_OF[rest] : undefined;
  return place ? { to: `/p/${profileId}/waiting`, search: { ...place, ...(place.filter === 'check' ? search : {}) } } : { to, search };
}

export function useWaitingDoor(): (target: LinkTarget) => LinkTarget {
  return useWaitingOn() ? waitingDoor : (target) => target;
}
