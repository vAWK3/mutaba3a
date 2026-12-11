import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { fail, ok, stubApi } from '../../__tests__/harness';
import { putWithProgress, uploadExpenseReceipt } from '../receiptUpload';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * MUT-491 (R1): the expense drawer's uploads share the library's start → PUT → complete steps and its cleanup rule
 * (receiptQueries.test.ts covers the library side): a failed PUT deletes the PENDING row, a refused (4xx) complete
 * deletes it, and a lost answer or a 5xx keeps it, since the receipt may be in.
 */
describe('uploadExpenseReceipt (MUT-491 R1)', () => {
  const P = '11111111-1111-4111-8111-111111111111';
  const E = 'e0000000-0000-4000-8000-000000000001';
  const R = 'b0000000-0000-4000-8000-000000000001';
  const base = `/v1/expenses/${E}/receipts`;
  const started = () => ok({ receipt: { id: R }, upload: { url: `https://storage.googleapis.com/b/${R}`, method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2099-01-01T00:00:00Z' } }, 201);
  const file = new File(['%PDF'], 'taxi.pdf', { type: 'application/pdf' });
  const putOk = () => new Response(null, { status: 200 });
  const deleted = () => new Response(null, { status: 204 });

  it('starts on the expense, PUTs the bytes without cookies, completes', async () => {
    const api = stubApi({ [`POST ${base}`]: started, [`PUT /b/${R}`]: putOk, [`POST ${base}/${R}/complete`]: () => ok({ id: R, status: 'READY' }) });
    await expect(uploadExpenseReceipt(P, E, file)).resolves.toMatchObject({ id: R, status: 'READY' });
    expect(api.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([`POST ${base}`, `PUT /b/${R}`, `POST ${base}/${R}/complete`]);
    expect(api.calls[0].body).toEqual({ filename: 'taxi.pdf', mimeType: 'application/pdf', sizeBytes: 4 });
    expect(api.fetchMock.mock.calls[1][1]).toMatchObject({ credentials: 'omit' });
  });

  it('MUT-1695: counts receipt_filed once the file is stored, and not when it fails', async () => {
    trackPortal.mockClear();
    stubApi({ [`POST ${base}`]: started, [`PUT /b/${R}`]: () => new Response(null, { status: 403 }), [`DELETE ${base}/${R}`]: deleted });
    await expect(uploadExpenseReceipt(P, E, file)).rejects.toBeInstanceOf(ApiError);
    expect(trackPortal).not.toHaveBeenCalled();
    stubApi({ [`POST ${base}`]: started, [`PUT /b/${R}`]: putOk, [`POST ${base}/${R}/complete`]: () => ok({ id: R, status: 'READY' }) });
    await uploadExpenseReceipt(P, E, file);
    expect(trackPortal).toHaveBeenCalledTimes(1);
    expect(trackPortal).toHaveBeenCalledWith('receipt_filed', { to: 'expense' });
  });

  it('a failed PUT deletes the PENDING row, then throws', async () => {
    const api = stubApi({ [`POST ${base}`]: started, [`PUT /b/${R}`]: () => new Response(null, { status: 403 }), [`DELETE ${base}/${R}`]: deleted });
    await expect(uploadExpenseReceipt(P, E, file)).rejects.toBeInstanceOf(ApiError);
    expect(api.count(`DELETE ${base}/${R}`)).toBe(1);
  });

  it('a refused complete deletes; a failed delete still throws the original error', async () => {
    const api = stubApi({ [`POST ${base}`]: started, [`PUT /b/${R}`]: putOk, [`POST ${base}/${R}/complete`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'UPLOAD_MISMATCH' }), [`DELETE ${base}/${R}`]: () => fail(500, 'INTERNAL') });
    await expect(uploadExpenseReceipt(P, E, file)).rejects.toMatchObject({ status: 422 });
    expect(api.count(`DELETE ${base}/${R}`)).toBe(1);
  });

  it('a complete whose answer was lost keeps the receipt (it may be in)', async () => {
    const api = stubApi({ [`POST ${base}`]: started, [`PUT /b/${R}`]: putOk, [`POST ${base}/${R}/complete`]: () => fail(502, 'UNKNOWN') });
    await expect(uploadExpenseReceipt(P, E, file)).rejects.toMatchObject({ status: 502 });
    expect(api.count(`DELETE ${base}/${R}`)).toBe(0);
  });

  it('a refused start leaves nothing to delete', async () => {
    const api = stubApi({ [`POST ${base}`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'TOO_MANY_RECEIPTS' }) });
    await expect(uploadExpenseReceipt(P, E, file)).rejects.toMatchObject({ status: 422 });
    expect(api.calls).toHaveLength(1);
  });
});

/** MUT-509: the inbox's PUT reports progress, so it is an XMLHttpRequest (fetch reports none). */
describe('putWithProgress', () => {
  class FakeXhr {
    static last: FakeXhr;
    status = 0;
    withCredentials = true;
    sent: unknown = null;
    headers: Record<string, string> = {};
    upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      FakeXhr.last = this;
    }
    open() {}
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    send(body: unknown) {
      this.sent = body;
    }
  }
  const file = new File(['abc'], 'a.pdf', { type: 'application/pdf' });

  it('sends the headers without credentials and reports progress 0–100', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const progress = vi.fn();
    const done = putWithProgress('https://storage.example/x', { 'Content-Type': 'application/pdf' }, file, progress);
    const xhr = FakeXhr.last;
    expect(xhr.withCredentials).toBe(false);
    expect(xhr.headers).toEqual({ 'Content-Type': 'application/pdf' });
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
    xhr.status = 200;
    xhr.onload?.();
    await done;
    expect(progress.mock.calls.map((c) => c[0])).toEqual([25, 100]);
    expect(xhr.sent).toBe(file);
  });

  it('turns a non-2xx answer and a network failure into ApiErrors', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const refused = putWithProgress('https://storage.example/x', {}, file, () => {});
    FakeXhr.last.status = 403;
    FakeXhr.last.onload?.();
    await expect(refused).rejects.toMatchObject({ status: 403 });
    const lost = putWithProgress('https://storage.example/x', {}, file, () => {});
    FakeXhr.last.onerror?.();
    await expect(lost).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
    expect(ApiError).toBeDefined();
  });
});
