import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { documentSearchReady, MAX_QUERY } from '../pages/client-books/deskDocumentSearchRules';
import { useOnline } from './useOnline';

export const DOCUMENT_SEARCH_WAIT_MS = 250;

/**
 * MUT-1838: the issued documents of every client book that match what is typed (GET /v1/clients/documents). Waits for a
 * pause, cancels the request before it, and only ever answers for what is in the box now.
 */
export function useDeskDocumentSearch(typed: string, mine: boolean, enabled: boolean) {
  const q = typed.trim().slice(0, MAX_QUERY);
  const ready = enabled && documentSearchReady(q);
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(q), DOCUMENT_SEARCH_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [q]);
  const online = useOnline();
  const current = ready && settled === q;
  const query = useQuery({
    queryKey: ['clientDocumentSearch', current ? q : '', mine],
    queryFn: ({ signal }) => api.searchClientDocuments({ q, mine: mine ? 'true' : undefined }, signal),
    enabled: current && online,
    retry: false,
    staleTime: 30_000,
    gcTime: 60_000,
  });
  const state = !online ? ('offline' as const) : !current || query.isPending ? ('loading' as const) : query.isError ? ('error' as const) : ('done' as const);
  return { ready, state, items: state === 'done' ? (query.data?.items ?? []) : [], retry: () => void query.refetch() };
}
