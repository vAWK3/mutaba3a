import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useOnline } from '../../data/useOnline';
import { MAX_QUERY, searchReady, type ClientMatch, type SearchItem, type SearchKind, type SearchScope } from './searchRules';

export const SEARCH_WAIT_MS = 250;

export interface Found {
  groups: Array<{ kind: SearchKind; items: SearchItem[]; more: boolean }>;
  clients: ClientMatch[];
}

async function ask(scope: SearchScope, q: string, kind: SearchKind | null, signal: AbortSignal): Promise<Found> {
  if (scope.kind === 'clients') {
    const body = await api.searchClients({ q }, signal);
    return { clients: body.clients, groups: body.documents.length > 0 ? [{ kind: 'documents', items: body.documents, more: false }] : [] };
  }
  const body = { q, ...(kind ? { kind } : {}) };
  const { groups } = await (scope.kind === 'all' ? api.searchMyBusinesses(body, signal) : api.search(scope.profileId, body, signal));
  return { clients: [], groups };
}

/**
 * MUT-2546: what the server finds for what is typed. Waits for a pause and cancels the request before it. An answer
 * belongs to its own text: an older one can never take the place of a newer. The last answer stays in sight, marked
 * `waiting`, until the next arrives.
 */
export function usePortalSearch(typed: string, scope: SearchScope, kind: SearchKind | null) {
  const q = typed.trim().slice(0, MAX_QUERY);
  const ready = searchReady(q);
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(q), SEARCH_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [q]);
  const online = useOnline();
  const place = scope.kind === 'business' ? scope.profileId : scope.kind;
  const asked = ready && searchReady(settled);
  const query = useQuery({
    queryKey: ['portalSearch', place, asked ? settled : '', kind],
    queryFn: ({ signal }) => ask(scope, settled, kind, signal),
    enabled: asked && online,
    retry: false,
    staleTime: 30_000,
    gcTime: 60_000,
    placeholderData: (before, asking) => (asking?.queryKey[1] === place ? before : undefined),
  });
  const current = settled === q && !query.isPlaceholderData;
  const state = !ready ? ('idle' as const) : !online ? ('offline' as const) : current && query.isError ? ('error' as const) : current && query.isSuccess ? ('done' as const) : ('waiting' as const);
  return { state, found: state === 'done' || state === 'waiting' ? (query.data ?? null) : null, retry: () => void query.refetch() };
}
