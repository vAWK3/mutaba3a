import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type IssuedDocument } from '../api/client';
import { profileKey } from '../session/me';

/**
 * MUT-2829: what went out from the issue form and has no answer yet. Only the request's key is kept (and for "Same
 * payment" the two ids), never the document, so a form closed or a page reloaded before the answer asks the server what
 * became of it instead of issuing again.
 */
export interface SentIssue {
  key: string;
  /** When it went out, ms. */
  at: number;
  put?: { invoiceId: string; paymentId: string };
}

const storeKey = (profileId: string) => `mtb3a.sentIssues.${profileId}`;
const isSent = (value: unknown): value is SentIssue => typeof (value as SentIssue | null)?.key === 'string' && typeof (value as SentIssue).at === 'number';

export function sentIssues(profileId: string): SentIssue[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storeKey(profileId)) ?? '[]');
    return Array.isArray(value) ? value.filter(isSent) : [];
  } catch {
    return [];
  }
}

function write(profileId: string, sent: readonly SentIssue[]): void {
  try {
    if (sent.length > 0) localStorage.setItem(storeKey(profileId), JSON.stringify(sent));
    else localStorage.removeItem(storeKey(profileId));
  } catch {
    // Without storage the open form still holds it.
  }
}

export const rememberSent = (profileId: string, sent: Omit<SentIssue, 'at'>) => write(profileId, [...sentIssues(profileId).filter((s) => s.key !== sent.key), { ...sent, at: Date.now() }]);
export const forgetSent = (profileId: string, keys: readonly string[]) => write(profileId, sentIssues(profileId).filter((s) => !keys.includes(s.key)));

/** What had landed: a document that was issued, or the invoice a payment was put on. */
export interface Landed {
  kind: 'issued' | 'put';
  document: Pick<IssuedDocument, 'id' | 'docType' | 'number' | 'displayNumber'>;
}

/** One that just left may not have reached the server yet: "nothing" is not believed before this. */
const ON_ITS_WAY_MS = 10_000;

async function outcomeOf(profileId: string, sent: SentIssue): Promise<Landed | 'running' | null> {
  const { status, document } = await api.issueRequest(profileId, sent.key);
  if (status === 'RUNNING') return 'running';
  if (document) return { kind: 'issued', document };
  if (sent.put) {
    const { invoiceId, paymentId } = sent.put;
    const { onInvoice } = await api.recordedMoney(profileId, { documentId: invoiceId });
    if (onInvoice.some((p) => p.paymentId === paymentId)) return { kind: 'put', document: await api.issuedDocument(profileId, invoiceId) };
  }
  return Date.now() - sent.at < ON_ITS_WAY_MS ? 'running' : null;
}

const ASK_AGAIN_MS = 3000;

/** Asked once as the form opens, for what was sent before it; `unknown` until every one of them has an answer. */
export function useSentBefore(profileId: string) {
  const queryClient = useQueryClient();
  const [before] = useState(() => sentIssues(profileId));
  const asked = useQuery({
    queryKey: ['sent-issues', profileId, ...before.map((s) => s.key)],
    enabled: before.length > 0,
    networkMode: 'always',
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async () => {
      // One answered meanwhile in another tab is not news here.
      const keys = new Set(sentIssues(profileId).map((s) => s.key));
      const found = await Promise.all(before.filter((s) => keys.has(s.key)).map((s) => outcomeOf(profileId, s)));
      return { running: found.includes('running'), landed: found.filter((f): f is Landed => f !== null && f !== 'running') };
    },
    refetchInterval: (query) => (query.state.data?.running && !query.state.error ? ASK_AGAIN_MS : false),
  });
  const settled = asked.data !== undefined && !asked.data.running && !asked.isError;
  const landed = settled ? asked.data.landed : [];
  const some = landed.length > 0;
  useEffect(() => {
    if (!settled) return;
    forgetSent(profileId, before.map((s) => s.key));
    if (some) void queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
  }, [settled, some, before, profileId, queryClient]);
  return {
    unknown: before.length > 0 && !settled,
    asking: asked.isFetching && !asked.data?.running,
    running: asked.data?.running === true && !asked.isError,
    error: asked.error,
    askAgain: () => void asked.refetch(),
    landed,
  };
}
