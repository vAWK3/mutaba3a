import { useWaitingOn } from '../../data/waitingQueries';
import type { WaitingFilterKey } from '../../data/filters';

/** The lists that wait, by the end of today's address. Books check and Month close are one thing to do each, so they still open themselves. */
const FILTER_OF: Record<string, WaitingFilterKey> = {
  '/review': 'check',
  '/expenses/approve': 'approve',
  '/documents/to-issue': 'documents',
  '/expenses/needs-receipt': 'documents',
  '/expenses/bills': 'pay',
};

export interface LinkTarget {
  to: string;
  search?: Record<string, string | true> | undefined;
}

/** MUT-2542: a Home card or line that led to one waiting list opens Waiting for you on the right filter; every other address, and everyone without the sidebar, keeps its own. */
export function waitingDoor({ to, search }: LinkTarget): LinkTarget {
  const [, profileId, rest] = /^\/p\/([^/]+)(\/.+)$/.exec(to) ?? [];
  const filter = rest ? FILTER_OF[rest] : undefined;
  return filter ? { to: `/p/${profileId}/waiting`, search: { filter, ...(filter === 'check' ? search : {}) } } : { to, search };
}

export function useWaitingDoor(): (target: LinkTarget) => LinkTarget {
  return useWaitingOn() ? waitingDoor : (target) => target;
}
