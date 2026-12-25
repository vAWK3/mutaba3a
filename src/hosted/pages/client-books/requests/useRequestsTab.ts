import { useDocumentRequests, useRequestOptions } from '../../../data/requestQueries';

/**
 * MUT-1850: whether a client's book has a Documents tab. It does when the office has asked this client before, or may ask
 * now. A server without Makhzan answers 404 and the options are never asked for.
 */
export function useRequestsTab(clientId: string): boolean {
  const list = useDocumentRequests(clientId);
  const asked = (list.data?.requests.length ?? 0) > 0;
  const options = useRequestOptions(clientId, list.isSuccess && !asked);
  return list.isSuccess && (asked || options.data?.canSend === true);
}
