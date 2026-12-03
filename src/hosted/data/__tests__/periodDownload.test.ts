import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { ORG_B, fail, ok, stubApi } from '../../__tests__/harness';
import { PERIOD_DOWNLOAD_STREAM, STREAM_PATH, aboutSize, downloadProblem, isDownloadErrorHash, notePressed, periodDownloadsOn, postDownload, readDownloadError, stashRefusedDownload, submitDownload, takeRefusedDownload } from '../periodDownload';

/** MUT-562 (D7): a period download is a hidden form POST of the ticket to the stream, into a hidden frame. */

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function captureSubmits() {
  const sent: { action: string; method: string; target: string; fields: Record<string, string> }[] = [];
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    sent.push({ action: this.getAttribute('action')!, method: this.method, target: this.target, fields: Object.fromEntries(new FormData(this) as unknown as Iterable<[string, string]>) });
  });
  return sent;
}

describe('submitDownload', () => {
  it('posts the ticket in the body, never in the URL, from a top-level form (the API’s CSP forbids framing)', () => {
    const sent = captureSubmits();
    submitDownload('ticket-123');
    expect(sent).toEqual([{ action: STREAM_PATH, method: 'post', target: '_self', fields: { ticket: 'ticket-123', returnTo: '/' } }]);
    expect(sent[0]!.action).not.toContain('ticket-123');
    expect(document.querySelector('iframe')).toBeNull();
    expect(document.querySelector('form')).toBeNull();
  });

  it('a share link’s download carries its viewer token too', () => {
    const sent = captureSubmits();
    submitDownload('t1', 'viewer-1');
    submitDownload('t2', 'viewer-1');
    expect(sent.map((s) => s.fields)).toEqual([
      { ticket: 't1', viewerToken: 'viewer-1', returnTo: '/' },
      { ticket: 't2', viewerToken: 'viewer-1', returnTo: '/' },
    ]);
  });
});

describe('downloadProblem', () => {
  it('maps the caps and refusals to what the person can do', () => {
    expect(downloadProblem(new ApiError(422, 'VALIDATION_FAILED', 'x', { reason: 'PERIOD_TOO_LARGE' }))).toEqual({ kind: 'tooLarge' });
    expect(downloadProblem(new ApiError(422, 'VALIDATION_FAILED', 'x', { reason: 'AS_OF' }))).toEqual({ kind: 'asOf' });
    expect(downloadProblem(new ApiError(429, 'RATE_LIMITED', 'x', null, null, 120))).toEqual({ kind: 'rateLimited', minutes: 2 });
    expect(downloadProblem(new ApiError(404, 'NOT_FOUND', 'x'))).toEqual({ kind: 'unavailable' });
    expect(downloadProblem(new Error('x'))).toEqual({ kind: 'unreachable' });
  });

  it('says about how big', () => {
    expect(aboutSize(4.2 * 1024 * 1024, 'en')).toBe('4 MB');
    expect(aboutSize(300 * 1024, 'en')).toBe('300 KB');
    expect(aboutSize(10, 'en')).toBe('1 KB');
  });
});

/** MUT-561 + MUT-314: the owner download's form post, and the probe that tells whether the server has downloads on. */
describe('postDownload', () => {
  it('posts the ticket in a form body (never a URL) to the stream, then removes the form', () => {
    const seen: { method: string; action: string; ticket: string | null }[] = [];
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
      seen.push({ method: this.method, action: new URL(this.action).pathname, ticket: (this.elements.namedItem('ticket') as HTMLInputElement | null)?.value ?? null });
    });
    postDownload('t-123');
    expect(seen).toEqual([{ method: 'post', action: PERIOD_DOWNLOAD_STREAM, ticket: 't-123' }]);
    expect(document.querySelector('form')).toBeNull();
  });
});

describe('periodDownloadsOn', () => {
  it('404 (switched off) is off; a validation refusal (on, nothing minted) is on', async () => {
    stubApi({ 'GET /v1/period-downloads/ticket': () => fail(404, 'NOT_FOUND') });
    expect(await periodDownloadsOn(ORG_B)).toBe(false);
    const stub = stubApi({ 'GET /v1/period-downloads/ticket': () => fail(422, 'VALIDATION_FAILED', [{ path: ['type'] }]) });
    expect(await periodDownloadsOn(ORG_B)).toBe(true);
    expect(stub.calls[0].url.searchParams.get('type')).toBe('none');
    stubApi({ 'GET /v1/period-downloads/ticket': () => ok({}) });
    expect(await periodDownloadsOn(ORG_B)).toBe(true);
  });
});

describe('returnTo (MUT-578)', () => {
  it('names this page’s path and query, never its fragment', () => {
    const sent = captureSubmits();
    window.history.replaceState(null, '', '/client-books/p1?preset=custom&from=2026-07#old');
    submitDownload('t');
    window.history.replaceState(null, '', '/');
    expect(sent[0]!.fields.returnTo).toBe('/client-books/p1?preset=custom&from=2026-07');
  });
});

describe('readDownloadError (MUT-578)', () => {
  it.each([
    ['#download-error=UNAVAILABLE', { kind: 'unavailable' }],
    ['download-error=UNAVAILABLE', { kind: 'unavailable' }],
    ['#download-error=BUSY&retry=3', { kind: 'rateLimited', minutes: 3 }],
    ['#download-error=BUSY', { kind: 'rateLimited', minutes: 1 }],
    ['#download-error=BUSY&retry=junk', { kind: 'rateLimited', minutes: 1 }],
    ['#download-error=FAILED', { kind: 'unreachable' }],
  ])('%s', (hash, problem) => {
    expect(readDownloadError(hash)).toEqual(problem);
  });

  it.each(['', '#', '#abc', '#download-error=', '#download-error=OTHER', 'x#download-error=FAILED'])('garbage %j is no refusal', (hash) => {
    expect(readDownloadError(hash)).toBeNull();
  });

  it('a link token is never taken for one, and the refusal is told from a token', () => {
    expect(isDownloadErrorHash('t'.repeat(43))).toBe(false);
    expect(isDownloadErrorHash('#download-error=FAILED')).toBe(true);
    expect(isDownloadErrorHash('download-error=FAILED')).toBe(true);
  });
});

describe('takeRefusedDownload (MUT-578)', () => {
  afterEach(() => {
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    takeRefusedDownload(['a', 'b', 'report', 'receipts'], 'a');
  });

  it('reads the address once, strips the fragment, and gives the problem to the pressed slot only once', () => {
    window.history.replaceState(null, '', '/client-books/p1?x=1#download-error=UNAVAILABLE');
    notePressed('receipts');
    expect(takeRefusedDownload(['report'])).toBeNull();
    expect(window.location.hash).toBe('');
    const got = takeRefusedDownload(['report', 'receipts'], 'report');
    expect(got).toEqual({ slot: 'receipts', problem: { kind: 'unavailable' } });
    expect(window.location.hash).toBe('');
    expect(window.location.pathname + window.location.search).toBe('/client-books/p1?x=1');
    expect(takeRefusedDownload(['report', 'receipts'], 'report')).toBeNull();
  });

  it('with no known press it goes to the fallback slot; with none and no fallback it is dropped', () => {
    expect(stashRefusedDownload('#download-error=FAILED')).toBe(true);
    expect(takeRefusedDownload(['report', 'receipts'], 'report')).toEqual({ slot: 'report', problem: { kind: 'unreachable' } });
    expect(stashRefusedDownload('#download-error=FAILED')).toBe(true);
    expect(takeRefusedDownload(['row:1'])).toBeNull();
  });

  it('a fragment that is not a refusal is left alone', () => {
    window.history.replaceState(null, '', '/share#abc');
    expect(takeRefusedDownload(['report'], 'report')).toBeNull();
    expect(window.location.hash).toBe('#abc');
  });
});
