import type { AccountantClientWithStats, ClientDocumentRequestCounts } from '../../../api/client';
import { useRequestCounts, useRequestOptions } from '../../../data/requestQueries';

/** MUT-1850: the desk's side of document requests: a client's counts under their name, and the way to ask from a row. */
export interface DeskRequests {
  counts: ReadonlyMap<string, ClientDocumentRequestCounts>;
  /** The office may send: the row offers "Request documents". */
  canAsk: boolean;
}

/**
 * Whether the office may send is the same for every client it writes for, so one of them answers it. A server without
 * Makhzan answers 404 to the counts, and nothing more is asked.
 */
export function useDeskRequests(clients: readonly AccountantClientWithStats[]): DeskRequests {
  const counts = useRequestCounts();
  const writable = clients.find((c) => c.canWrite === true && c.status === 'active')?.profileId ?? null;
  const options = useRequestOptions(writable, counts.isSuccess);
  return { counts: new Map((counts.data?.clients ?? []).map((c) => [c.profileId, c])), canAsk: counts.isSuccess && options.data?.canSend === true };
}

