import { useDocumentRequests, useRequestOptions } from '../../../data/requestQueries';

/**
 * MUT-1850: whether a client's book has a Documents tab. It does when the office has asked this client before, or may ask
 * now. A server without Makhzan answers 404 and the options are never asked for.
 */
export function useRequestsTab(clientId: string): boolean {
  const { data } = useDocumentRequests(clientId);
  // The book must open whatever this one read answers: an answer with no list means no tab.
  const listed = Array.isArray(data?.requests);
  const asked = listed && data.requests.length > 0;
  const options = useRequestOptions(clientId, listed && !asked);
  return listed && (asked || options.data?.canSend === true);
}
