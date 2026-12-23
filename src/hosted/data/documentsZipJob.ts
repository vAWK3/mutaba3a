import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { profileKey } from '../session/me';
import type { Language } from '../../lib/i18n/types';

/**
 * MUT-1173 (MUT-1640's job): a Documents zip too large to stream is prepared in the background. The row asks the server
 * to start it, then reads it every 3 s for the first minute and every 10 s after, only while the tab is visible (the
 * query's default). What was asked (`{from, to, lang, startedAt}`) is kept per profile in localStorage, so a reload,
 * another tab or the next visit finds the same job with one GET; a server that no longer has it (the finished zip is
 * handed out for 15 minutes) answers 404 and the row is quietly back to normal. Every preparing ends: the client gives up
 * after JOB_CAP_MS (the ticket carries no estimate to double) and shows the failed line.
 */

export const JOB_POLL_FAST_MS = 3_000;
export const JOB_POLL_SLOW_MS = 10_000;
export const JOB_FAST_WINDOW_MS = 60_000;
export const JOB_CAP_MS = 30 * 60_000;

/** The poll cadence `elapsedMs` after the job was asked for, or false once the client gives up. */
export function jobPollMs(elapsedMs: number): number | false {
  if (elapsedMs >= JOB_CAP_MS) return false;
  return elapsedMs < JOB_FAST_WINDOW_MS ? JOB_POLL_FAST_MS : JOB_POLL_SLOW_MS;
}

export interface StoredJob {
  from: string;
  to: string;
  lang: Language;
  startedAt: number;
  /** What the ticket said the zip holds, so a returning row can still say it. */
  estimate?: { receipts: number; issued: number; receiptBytes: number } | undefined;
}

const storeKey = (profileId: string) => `mtb3a.documentsZip.${profileId}`;
const sentKey = (profileId: string) => `mtb3a.documentsZip.sent.${profileId}`;

export function readStoredJob(profileId: string): StoredJob | null {
  try {
    const raw = localStorage.getItem(storeKey(profileId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredJob>;
    if (typeof value.from !== 'string' || typeof value.to !== 'string' || typeof value.lang !== 'string' || typeof value.startedAt !== 'number') return null;
    return value as StoredJob;
  } catch {
    return null;
  }
}

function writeStoredJob(profileId: string, job: StoredJob | null): void {
  try {
    if (job) localStorage.setItem(storeKey(profileId), JSON.stringify(job));
    else localStorage.removeItem(storeKey(profileId));
  } catch {
    // Without storage the row still works until the page is left.
  }
}

/** The outcome is sent once per job (its start time names it), across reloads of the page. */
function takeToSend(profileId: string, startedAt: number): boolean {
  try {
    const sent = sessionStorage.getItem(sentKey(profileId));
    if (sent === String(startedAt)) return false;
    sessionStorage.setItem(sentKey(profileId), String(startedAt));
  } catch {
    // Private mode: it may go twice after a reload; never blocks the row.
  }
  return true;
}

export const secondsBucket = (seconds: number): 'under_30' | 'between_30_120' | 'between_120_600' | 'over_600' => (seconds < 30 ? 'under_30' : seconds < 120 ? 'between_30_120' : seconds < 600 ? 'between_120_600' : 'over_600');

export type JobView =
  | { phase: 'idle' }
  | { phase: 'preparing'; done: number | null; total: number | null; offline: boolean }
  | { phase: 'ready'; estimate: StoredJob['estimate'] }
  | { phase: 'failed' };

export interface DocumentsZipDriver {
  view: JobView;
  /** POST: asks for the zip (again, after a failure). `estimate` is what the ticket said it holds. */
  start: (estimate?: StoredJob['estimate']) => Promise<void>;
  /** A fresh GET for the link, then the browser saves it; false when the zip is gone. */
  download: () => Promise<boolean>;
}

/** Saves a file from a signed link by a hidden anchor (nothing is held in memory). */
export function saveFromLink(url: string, filename: string, doc: Document = document): void {
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  a.hidden = true;
  doc.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
  }
}

/**
 * The job for one profile's period (`place` only names the analytics). Idle until `start()` or until a stored job for
 * the same months and language is found. The progress shown never moves backward.
 */
export function useDocumentsZipJob(profileId: string, months: { from: string; to: string }, lang: Language, place: 'owner' | 'client_books', now: () => number = Date.now): DocumentsZipDriver {
  const queryClient = useQueryClient();
  const { from, to } = months;
  const matches = (stored: StoredJob | null) => (stored && stored.from === from && stored.to === to && stored.lang === lang ? stored : null);
  const [job, setJob] = useState<StoredJob | null>(() => matches(readStoredJob(profileId)));
  // The months or language changed: the stored job of those months, or none.
  const [seen, setSeen] = useState({ from, to, lang });
  if (seen.from !== from || seen.to !== to || seen.lang !== lang) {
    setSeen({ from, to, lang });
    setJob(matches(readStoredJob(profileId)));
  }

  const key = profileKey(profileId, 'documentsZipJob', from, to, lang);
  const startedAt = job?.startedAt ?? null;
  const query = useQuery({
    queryKey: [...key, startedAt],
    enabled: startedAt !== null,
    retry: false,
    queryFn: ({ signal }) => api.documentsJob(profileId, { from, to, lang }, signal),
    refetchInterval: (q) => {
      if (startedAt === null) return false;
      const data = q.state.data;
      if (data && data.status !== 'preparing') return false;
      // A read that failed keeps trying, slowly (the same cap).
      return q.state.error ? (jobPollMs(now() - startedAt) === false ? false : JOB_POLL_SLOW_MS) : jobPollMs(now() - startedAt);
    },
  });

  const sawReady = useRef(false);
  const data = query.data;
  // The number shown never moves backward: the largest `done` seen for this job (kept in state, not read from a ref).
  const [maxDone, setMaxDone] = useState({ startedAt: -1, done: 0 });
  const seenDone = data?.progress && data.progress.total > 0 ? data.progress.done : 0;
  if (startedAt !== null && (maxDone.startedAt !== startedAt || seenDone > maxDone.done)) setMaxDone({ startedAt, done: maxDone.startedAt === startedAt ? Math.max(maxDone.done, seenDone) : seenDone });
  const elapsed = startedAt === null ? 0 : now() - startedAt;
  const capped = startedAt !== null && data?.status === 'preparing' && elapsed >= JOB_CAP_MS;
  const gone = startedAt !== null && query.isSuccess && data === null;

  // The finished zip's link lapsed (404): quietly back to normal, and said once when it was ready but never taken.
  useEffect(() => {
    if (!gone || startedAt === null) return;
    if (sawReady.current && takeToSend(profileId, startedAt)) void trackPortal('documents_zip_prepared', { place, outcome: 'expired', seconds_bucket: secondsBucket((now() - startedAt) / 1000) });
    writeStoredJob(profileId, null);
    setJob(null);
  }, [gone, startedAt, profileId, place, now]);

  const outcome: 'ready' | 'failed' | null = data?.status === 'ready' ? 'ready' : data?.status === 'failed' || capped ? 'failed' : null;
  useEffect(() => {
    if (!outcome || startedAt === null) return;
    if (outcome === 'ready') sawReady.current = true;
    if (takeToSend(profileId, startedAt)) void trackPortal('documents_zip_prepared', { place, outcome, seconds_bucket: secondsBucket((now() - startedAt) / 1000) });
  }, [outcome, startedAt, profileId, place, now]);

  const start = useCallback(
    async (estimate?: StoredJob['estimate']) => {
      const at = now();
      const first = await api.startDocumentsJob(profileId, { from, to, lang });
      const next: StoredJob = { from, to, lang, startedAt: at, estimate };
      writeStoredJob(profileId, next);
      sawReady.current = false;
      queryClient.setQueryData([...key, at], first);
      setJob(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key is derived from the same values
    [profileId, from, to, lang, queryClient, now],
  );

  const download = useCallback(async () => {
    const fresh = await api.documentsJob(profileId, { from, to, lang });
    if (!fresh || fresh.status !== 'ready' || !fresh.file) {
      await queryClient.invalidateQueries({ queryKey: key });
      return false;
    }
    saveFromLink(fresh.file.url, fresh.file.filename);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key is derived from the same values
  }, [profileId, from, to, lang, queryClient]);

  let view: JobView = { phase: 'idle' };
  if (startedAt !== null && !gone) {
    if (data?.status === 'ready') view = { phase: 'ready', estimate: job?.estimate };
    else if (data?.status === 'failed' || capped) view = { phase: 'failed' };
    else {
      const progress = data?.progress && data.progress.total > 0 ? data.progress : null;
      const done = progress ? (maxDone.startedAt === startedAt ? Math.max(maxDone.done, progress.done) : progress.done) : null;
      view = { phase: 'preparing', done, total: progress ? progress.total : null, offline: query.isError };
    }
  }
  return { view, start, download };
}
