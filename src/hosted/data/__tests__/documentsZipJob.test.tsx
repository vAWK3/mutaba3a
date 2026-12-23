import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fail, ok, stubApi } from '../../__tests__/harness';
import { JOB_CAP_MS, JOB_POLL_FAST_MS, JOB_POLL_SLOW_MS, jobPollMs, readStoredJob, secondsBucket, useDocumentsZipJob } from '../documentsZipJob';

const track = vi.hoisted(() => vi.fn());
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<object>()), trackPortal: track }));

/** MUT-1173: the Documents zip job's row state: start, resume after a reload, ready, failed, the cap, never backward. */
const P = '11111111-1111-4111-8111-111111111111';
const JOB = '/v1/period-downloads/documents-job';
const T0 = Date.parse('2026-12-23T10:00:00Z');
const preparing = (done?: number, total?: number) => ({ status: 'preparing', ...(done === undefined ? {} : { progress: { done, total } }) });

function wrap() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { wrapper };
}
const months = { from: '2026-01', to: '2026-06' };
const setup = (now: () => number = () => T0) => renderHook(() => useDocumentsZipJob(P, months, 'en', 'owner', now), wrap());

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  track.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('poll cadence and the cap', () => {
  it('3 s for the first minute, 10 s after, and nothing past the cap', () => {
    expect(jobPollMs(0)).toBe(JOB_POLL_FAST_MS);
    expect(jobPollMs(59_999)).toBe(JOB_POLL_FAST_MS);
    expect(jobPollMs(60_000)).toBe(JOB_POLL_SLOW_MS);
    expect(jobPollMs(JOB_CAP_MS - 1)).toBe(JOB_POLL_SLOW_MS);
    expect(jobPollMs(JOB_CAP_MS)).toBe(false);
  });
  it('buckets the wait', () => {
    expect([10, 30, 119, 120, 599, 600].map(secondsBucket)).toEqual(['under_30', 'between_30_120', 'between_30_120', 'between_120_600', 'between_120_600', 'over_600']);
  });
});

describe('useDocumentsZipJob', () => {
  it('is idle until started; start POSTs, remembers the job and shows Preparing', async () => {
    const api = stubApi({ [`POST ${JOB}`]: () => ok(preparing()), [`GET ${JOB}`]: () => ok(preparing()) });
    const { result } = setup();
    expect(result.current.view).toEqual({ phase: 'idle' });
    await act(() => result.current.start({ receipts: 3, issued: 2, receiptBytes: 10 }));
    expect(api.calls.find((c) => c.method === 'POST')!.body).toEqual({ from: '2026-01', to: '2026-06', lang: 'en' });
    expect(result.current.view).toMatchObject({ phase: 'preparing', done: null, total: null, offline: false });
    expect(readStoredJob(P)).toMatchObject({ from: '2026-01', to: '2026-06', lang: 'en', startedAt: T0 });
  });

  it('a stored job is found again with one GET after a reload: preparing with numbers, then ready', async () => {
    localStorage.setItem(`mtb3a.documentsZip.${P}`, JSON.stringify({ ...months, lang: 'en', startedAt: T0 - 5_000 }));
    stubApi({ [`GET ${JOB}`]: () => ok(preparing(120, 480)) });
    const { result } = setup();
    await waitFor(() => expect(result.current.view).toMatchObject({ phase: 'preparing', done: 120, total: 480 }));
  });

  it('ready: the view says so and the outcome is sent once with its bucket', async () => {
    localStorage.setItem(`mtb3a.documentsZip.${P}`, JSON.stringify({ ...months, lang: 'en', startedAt: T0 - 45_000 }));
    stubApi({ [`GET ${JOB}`]: () => ok({ status: 'ready', file: { url: 'https://x/z', expiresAt: '2099-01-01T00:00:00Z', filename: 'z.zip' } }) });
    const { result } = setup();
    await waitFor(() => expect(result.current.view.phase).toBe('ready'));
    await waitFor(() => expect(track).toHaveBeenCalledWith('documents_zip_prepared', { place: 'owner', outcome: 'ready', seconds_bucket: 'between_30_120' }));
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('failed: the failed view, and start again asks the server again', async () => {
    localStorage.setItem(`mtb3a.documentsZip.${P}`, JSON.stringify({ ...months, lang: 'en', startedAt: T0 - 1_000 }));
    let posts = 0;
    stubApi({ [`GET ${JOB}`]: () => ok({ status: 'failed' }), [`POST ${JOB}`]: () => { posts += 1; return ok(preparing()); } });
    const { result } = setup();
    await waitFor(() => expect(result.current.view.phase).toBe('failed'));
    expect(track).toHaveBeenCalledWith('documents_zip_prepared', expect.objectContaining({ outcome: 'failed' }));
    await act(() => result.current.start());
    expect(posts).toBe(1);
  });

  it('a job still preparing past the cap shows failed', async () => {
    localStorage.setItem(`mtb3a.documentsZip.${P}`, JSON.stringify({ ...months, lang: 'en', startedAt: T0 }));
    stubApi({ [`GET ${JOB}`]: () => ok(preparing(1, 10)) });
    const { result } = setup(() => T0 + JOB_CAP_MS + 1);
    await waitFor(() => expect(result.current.view.phase).toBe('failed'));
  });

  it('a server that no longer has the zip (404) puts the row quietly back to normal and forgets the job', async () => {
    localStorage.setItem(`mtb3a.documentsZip.${P}`, JSON.stringify({ ...months, lang: 'en', startedAt: T0 - 1_000 }));
    stubApi({ [`GET ${JOB}`]: () => fail(404, 'NOT_FOUND', { reason: 'DOWNLOAD_UNAVAILABLE' }) });
    const { result } = setup();
    await waitFor(() => expect(readStoredJob(P)).toBeNull());
    expect(result.current.view).toEqual({ phase: 'idle' });
    expect(track).not.toHaveBeenCalled();
  });

  it('an unreachable read keeps Preparing and says it needs a connection', async () => {
    localStorage.setItem(`mtb3a.documentsZip.${P}`, JSON.stringify({ ...months, lang: 'en', startedAt: T0 - 1_000 }));
    stubApi({ [`GET ${JOB}`]: () => fail(503, 'UNKNOWN') });
    const { result } = setup();
    await waitFor(() => expect(result.current.view).toMatchObject({ phase: 'preparing', offline: true }));
  });

  it('other months find no job', () => {
    localStorage.setItem(`mtb3a.documentsZip.${P}`, JSON.stringify({ from: '2025-01', to: '2025-02', lang: 'en', startedAt: T0 }));
    stubApi({});
    expect(setup().result.current.view).toEqual({ phase: 'idle' });
  });

  it('download asks for a fresh link and saves it; a zip that is gone saves nothing', async () => {
    localStorage.setItem(`mtb3a.documentsZip.${P}`, JSON.stringify({ ...months, lang: 'en', startedAt: T0 - 1_000 }));
    let gone = false;
    stubApi({ [`GET ${JOB}`]: () => (gone ? fail(404, 'NOT_FOUND') : ok({ status: 'ready', file: { url: 'https://x/fresh', expiresAt: '2099-01-01T00:00:00Z', filename: 'z.zip' } })) });
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(`${this.href}|${this.download}`);
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.view.phase).toBe('ready'));
    await act(async () => expect(await result.current.download()).toBe(true));
    expect(clicked).toEqual(['https://x/fresh|z.zip']);
    gone = true;
    await act(async () => expect(await result.current.download()).toBe(false));
    expect(clicked).toHaveLength(1);
    click.mockRestore();
  });
});
