import { useQuery } from '@tanstack/react-query';
import { ApiError, apiErrorReason, request, retryMinutes, type PeriodDownloadTicket, type PeriodDownloadType } from '../api/client';
import { profileKey } from '../session/me';
import { getLocale } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';

/**
 * MUT-562 (D7, over MUT-314's routes): a period download. A ticket is minted per file (it says what the period holds,
 * with the receipts zip's size), then posted to the stream by a form, so the browser's own downloader saves the file:
 * nothing in a URL, no Blob in memory. One module for every period download: the owner's (MUT-561's Sharing page), an
 * accountant's client book and a share link's page (MUT-562).
 *
 * Review fix 6: the form is top level (`target="_self"`), not a hidden frame. The API sends the portal's CSP, with
 * `frame-ancestors 'none'`, on every response, the stream included (server/src/app.ts PORTAL_CSP), so a framed download
 * can be blocked. An attachment answer leaves the page where it is. Review fix 5: a press always mints a fresh ticket
 * just before posting it (`PeriodDownloads`), so an expired or spent ticket is never posted; what's left (access
 * revoked in that second) used to answer the stream's JSON 404. MUT-578 closes that gap: the form also sends `returnTo`
 * (this page's path), and a refused post comes back as a 303 to it with `#download-error=UNAVAILABLE|BUSY&retry=n|FAILED`,
 * which the page reads once (`takeRefusedDownload`) and strips from the address bar.
 */

export const STREAM_PATH = '/v1/period-downloads/stream';
/** Past this, the panel's `asOf` (at most 24 hours back on the server) is taken again. */
export const AS_OF_REFRESH_MS = 20 * 60 * 60 * 1000;

/** The page to come back to when the stream refuses the post: this one, without its fragment. */
const returnToOf = (doc: Document): string => `${doc.location.pathname}${doc.location.search}`;

/** Posts the ticket (and a share link's viewer token) to the stream; the file arrives as an attachment. */
export function submitDownload(ticket: string, viewerToken?: string, doc: Document = document): void {
  const form = doc.createElement('form');
  form.method = 'post';
  form.action = STREAM_PATH;
  form.target = '_self';
  form.hidden = true;
  const fields: [string, string][] = [['ticket', ticket], ...(viewerToken ? ([['viewerToken', viewerToken]] as [string, string][]) : []), ['returnTo', returnToOf(doc)]];
  for (const [name, value] of fields) {
    const input = doc.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  doc.body.appendChild(form);
  try {
    form.submit();
  } finally {
    form.remove();
  }
}

const REFUSED_PREFIX = '#download-error=';
const PRESSED_KEY = 'mtb3a.download.pressed';
/** The router's `location.hash` has no `#`, `window.location.hash` has. */
const withHash = (hash: string): string => (hash.startsWith('#') ? hash : `#${hash}`);

/** Which press posted the form (a panel's type, the owner's row, a client's row), so its refusal lands where it was pressed. */
export function notePressed(slot: string): void {
  try {
    sessionStorage.setItem(PRESSED_KEY, slot);
  } catch {
    // Private mode: the refusal then lands in the default slot.
  }
}

/** `retry=3` as 3 (the portal reads no numbers with Number or parseInt); anything else is 1. */
function wholeMinutes(raw: string | null): number {
  if (!raw || !/^\d{1,4}$/.test(raw)) return 1;
  return Math.max(1, [...raw].reduce((n, digit) => n * 10 + '0123456789'.indexOf(digit), 0));
}

/** `download-error=UNAVAILABLE`, `…=BUSY&retry=2` or `…=FAILED` (with or without the `#`): the problem it names, else null. */
export function readDownloadError(raw: string): DownloadProblem | null {
  const hash = withHash(raw);
  if (!hash.startsWith(REFUSED_PREFIX)) return null;
  const params = new URLSearchParams(hash.slice(1));
  const code = params.get('download-error');
  if (code === 'UNAVAILABLE') return { kind: 'unavailable' };
  if (code === 'BUSY') return { kind: 'rateLimited', minutes: wholeMinutes(params.get('retry')) };
  if (code === 'FAILED') return { kind: 'unreachable' };
  return null;
}

export const isDownloadErrorHash = (hash: string): boolean => withHash(hash).startsWith(REFUSED_PREFIX);

/** A refusal read from the address once, waiting for the component that was pressed to take it. */
let refused: { problem: DownloadProblem; slot: string | null } | null = null;

/** Reads a refusal out of `hash` (the fragment is dropped from the address bar by the caller or here) and keeps it for `takeRefusedDownload`. */
export function stashRefusedDownload(hash: string): boolean {
  const problem = readDownloadError(hash);
  if (!problem) return false;
  let slot: string | null = null;
  try {
    slot = sessionStorage.getItem(PRESSED_KEY);
    sessionStorage.removeItem(PRESSED_KEY);
  } catch {
    // Without storage the slot is unknown.
  }
  refused = { problem, slot };
  return true;
}

/**
 * The refusal the stream sent this page back with, when it was one of `slots` that was pressed (a refusal with no known
 * press goes to `fallback`, when given). Reads the address once and strips the fragment (`replaceState`), so a reload
 * shows nothing. Returned once.
 */
export function takeRefusedDownload(slots: readonly string[], fallback?: string, win: Window = window): { slot: string; problem: DownloadProblem } | null {
  if (!refused && stashRefusedDownload(win.location.hash)) win.history.replaceState(win.history.state, '', `${win.location.pathname}${win.location.search}`);
  if (!refused) return null;
  const slot = refused.slot !== null && slots.includes(refused.slot) ? refused.slot : refused.slot === null ? fallback : undefined;
  if (slot === undefined || !slots.includes(slot)) return null;
  const { problem } = refused;
  refused = null;
  return { slot, problem };
}

export type DownloadProblem = { kind: 'asOf' } | { kind: 'tooLarge' } | { kind: 'rateLimited'; minutes: number } | { kind: 'unavailable' } | { kind: 'unreachable' };

/** What a refused mint means, in words the person can act on. */
export function downloadProblem(error: unknown): DownloadProblem {
  if (!(error instanceof ApiError)) return { kind: 'unreachable' };
  if (error.status === 422 && apiErrorReason(error) === 'PERIOD_TOO_LARGE') return { kind: 'tooLarge' };
  // The panel's asOf is too old for the server (more than 24 hours back): mint again with a new one
  if (error.status === 422 && apiErrorReason(error) === 'AS_OF') return { kind: 'asOf' };
  if (error.status === 429) return { kind: 'rateLimited', minutes: retryMinutes(error) };
  // MUT-1323: the detailed VAT report is no longer offered for the period (the profile changed since the row was drawn).
  if (error.status === 404 || (error.status === 422 && error.code === 'NOT_AVAILABLE')) return { kind: 'unavailable' };
  return { kind: 'unreachable' };
}

/** "about 4 MB" from bytes: whole megabytes, at least 1 (or KB under one). */
export function aboutSize(bytes: number, language: Language): string {
  const MB = 1024 * 1024;
  const fmt = (n: number) => new Intl.NumberFormat(getLocale(language)).format(n);
  if (bytes < MB) return `${fmt(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${fmt(Math.round(bytes / MB))} MB`;
}

export type Mint = (type: PeriodDownloadType, asOf: string) => Promise<PeriodDownloadTicket>;

/** MUT-561's name for the stream. */
export const PERIOD_DOWNLOAD_STREAM = STREAM_PATH;

/** MUT-561's owner download: the ticket alone (no viewer token). */
export function postDownload(ticket: string, doc: Document = document): void {
  submitDownload(ticket, undefined, doc);
}

/**
 * Whether this server has period downloads on. /v1/me doesn't say, and a real ticket would spend one of the hour's
 * starts, so this asks for a type that doesn't exist: switched off, every period-download route answers 404 before
 * anything reads the request; switched on, validation refuses the type (422) before any ticket is minted.
 */
export async function periodDownloadsOn(profileId: string, signal?: AbortSignal): Promise<boolean> {
  try {
    await request<unknown>('GET', '/v1/period-downloads/ticket', { profileId, query: { type: 'none' }, signal });
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return false;
    if (error instanceof ApiError && (error.status === 422 || error.status === 400)) return true;
    throw error;
  }
}

export function usePeriodDownloadsOn(profileId: string) {
  return useQuery({
    queryKey: profileKey(profileId, 'periodDownloadsOn'),
    queryFn: ({ signal }) => periodDownloadsOn(profileId, signal),
    staleTime: Infinity,
    retry: false,
  });
}
