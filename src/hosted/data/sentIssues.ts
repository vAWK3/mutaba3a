import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type IssueDocumentRequest, type IssuedDocument } from '../api/client';
import { profileKey, useMeOrNull } from '../session/me';

/**
 * MUT-2829: what went out from the issue form and has no answer yet. Only the request's key is kept (and for "Same
 * payment" the two ids), never the document, so a form closed or a page reloaded before the answer asks the server what
 * became of it instead of issuing again.
 */
export interface SentIssue {
  key: string;
  /** When it went out, ms. */
  at: number;
  put?: PutSent;
}
interface PutSent {
  invoiceId: string;
  paymentId: string;
}

/** Per person too: the server answers about a request only to whoever sent it. */
const storeKey = (profileId: string, userId: string) => `mtb3a.sentIssues.${profileId}.${userId}`;
const isSent = (value: unknown): value is SentIssue => typeof (value as SentIssue | null)?.key === 'string' && typeof (value as SentIssue).at === 'number';

function read(place: string): SentIssue[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(place) ?? '[]');
    return Array.isArray(value) ? value.filter(isSent) : [];
  } catch {
    return [];
  }
}

function write(place: string, sent: readonly SentIssue[]): void {
  try {
    if (sent.length > 0) localStorage.setItem(place, JSON.stringify(sent));
    else localStorage.removeItem(place);
  } catch {
    // Without storage the open form still holds it.
  }
}

/** What had landed: a document that was issued, or the invoice a payment was put on. */
export interface Landed {
  kind: 'issued' | 'put';
  document: Pick<IssuedDocument, 'id' | 'docType' | 'number' | 'displayNumber'>;
}

/** One that just left may not have reached the server yet: "nothing" is not believed before this. */
const ON_ITS_WAY_MS = 10_000;
/** Refused for good by the API itself, not by a proxy on the way (no such thing, not theirs): asking again changes nothing, so it can't hold the form. */
const neverAnswers = (error: unknown) => error instanceof ApiError && error.code !== 'UNKNOWN' && [400, 403, 404, 422].includes(error.status);
const orNull = (error: unknown) => {
  if (neverAnswers(error)) return null;
  throw error;
};

/** The invoice, when the payment is on it. */
async function putOn(profileId: string, { invoiceId, paymentId }: PutSent): Promise<IssuedDocument | null> {
  const found = await api.recordedMoney(profileId, { documentId: invoiceId }).catch(orNull);
  return found?.onInvoice.some((p) => p.paymentId === paymentId) ? api.issuedDocument(profileId, invoiceId) : null;
}

async function outcomeOf(profileId: string, { key, at, put }: SentIssue): Promise<Landed | 'running' | null> {
  const became = await api.issueRequest(profileId, key).catch(orNull);
  if (became?.document) return { kind: 'issued', document: became.document };
  // Where the payment is says more than a request that may have died after putting it there.
  const invoice = put ? await putOn(profileId, put) : null;
  if (invoice) return { kind: 'put', document: invoice };
  if (became?.status === 'RUNNING') return 'running';
  const age = Date.now() - at;
  return became && age >= 0 && age < ON_ITS_WAY_MS ? 'running' : null;
}

const stillRunning = (error: unknown) => error instanceof ApiError && error.code === 'OPERATION_IN_PROGRESS';

/** Issue, or the document an earlier send of this same request had issued when the server still counts it as running. */
export async function issueOnce(profileId: string, body: IssueDocumentRequest, key: string): Promise<IssuedDocument> {
  try {
    return await api.issueDocument(profileId, body, key);
  } catch (error) {
    const document = stillRunning(error) ? (await api.issueRequest(profileId, key).catch(() => null))?.document : null;
    if (document) return document;
    throw error;
  }
}

/** "Same payment", the same way. */
export async function putOnce(profileId: string, invoiceId: string, put: { paymentId: string; version: number }, key: string): Promise<IssuedDocument> {
  try {
    return await api.putPaymentOnInvoice(profileId, invoiceId, put, key);
  } catch (error) {
    const invoice = stillRunning(error) ? await putOn(profileId, { invoiceId, paymentId: put.paymentId }).catch(() => null) : null;
    if (invoice) return invoice;
    throw error;
  }
}

const ASK_AGAIN_MS = 3000;

/** The form's side: what was sent before it opened, or by another one since, is asked about; `unknown` until each has an answer. */
export function useSentIssues(profileId: string) {
  const place = storeKey(profileId, useMeOrNull()?.user.id ?? '');
  const queryClient = useQueryClient();
  const mine = useRef(new Set<string>());
  const [{ before, round }, setBefore] = useState(() => ({ before: read(place), round: 0 }));
  const waiting = before.length > 0;
  const asked = useQuery({
    // Each round is a new question: the same request may have been sent again since.
    queryKey: ['sent-issues', place, round, ...before.map((s) => s.key)],
    enabled: waiting,
    networkMode: 'always',
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async () => {
      // One answered meanwhile in another tab is not news here.
      const keys = new Set(read(place).map((s) => s.key));
      const found = await Promise.all(before.filter((s) => keys.has(s.key)).map((s) => outcomeOf(profileId, s)));
      return { running: found.includes('running'), landed: found.filter((f): f is Landed => f !== null && f !== 'running') };
    },
    refetchInterval: (query) => (query.state.data?.running && !query.state.error ? ASK_AGAIN_MS : false),
  });
  const settled = asked.data !== undefined && !asked.data.running && !asked.isError;
  const unknown = waiting && !settled;
  const landed = settled ? asked.data.landed : [];
  const some = landed.length > 0;
  useEffect(() => {
    if (!settled) return;
    const keys = before.map((s) => s.key);
    write(place, read(place).filter((s) => !keys.includes(s.key)));
    if (some) void queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
  }, [settled, some, before, place, profileId, queryClient]);
  return {
    unknown,
    asking: asked.isFetching && !asked.data?.running,
    running: asked.data?.running === true && !asked.isError,
    error: asked.error,
    askAgain: () => void asked.refetch(),
    landed,
    /** One sent by another form since this one opened (closed while it was still saving, another tab): asked about before anything goes out. */
    another: () => {
      const others = read(place).filter((s) => !mine.current.has(s.key));
      if (others.length === 0) return false;
      if (!unknown) setBefore({ before: others, round: round + 1 });
      return true;
    },
    remember: (key: string, put?: PutSent) => {
      mine.current.add(key);
      write(place, [...read(place).filter((s) => s.key !== key), { key, at: Date.now(), ...(put ? { put } : {}) }]);
    },
    forget: (key: string) => write(place, read(place).filter((s) => s.key !== key)),
  };
}
