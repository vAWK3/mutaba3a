import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect, type ReactNode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fail, ok, stubApi, type StubRequest } from '../../__tests__/harness';
import { stubXhrViaFetch } from '../../__tests__/xhr';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { ToastProvider } from '../../components/Toast';
import { useInvoiceFiles, type UploadRow } from '../useInvoiceFiles';
import { invoiceItem } from './invoiceInbox.fixtures';

/** MUT-509 (AC2, AC10): the inbox's uploads, start in chunks of 50 → PUT three at a time → complete per chunk. */

const P = '11111111-1111-4111-8111-111111111111';
const STORAGE = 'https://storage.googleapis.com/qa-bucket';

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  stubXhrViaFetch();
});
afterEach(() => vi.unstubAllGlobals());

type Files = ReturnType<typeof useInvoiceFiles>;
const sink: { files: Files | null } = { files: null };

function Probe() {
  const files = useInvoiceFiles(P);
  useEffect(() => {
    sink.files = files;
  });
  return (
    <ul>
      {files.rows.map((row: UploadRow) => (
        <li key={row.key} data-testid="row">
          {`${row.name}|${row.state}|${row.error ?? ''}|${row.retry ? 'retry' : ''}|${row.duplicate ? 'dup' : ''}`}
        </li>
      ))}
      {files.planLimit && <li data-testid="limit">{`${files.planLimit.limit}:${files.planLimit.gift ? 'gift' : 'cap'}`}</li>}
    </ul>
  );
}

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrap = (children: ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>{children}</ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>
  );
  render(wrap(<Probe />));
  return { queryClient };
}

const pdf = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' });
const rowsText = () => screen.queryAllByTestId('row').map((li) => li.textContent);

/** The inbox's start/complete, with each started id `id-<n>`; `complete` decides per id. */
function inbox(complete: (id: string) => object = (id) => ({ id, status: 'ready', reason: null, duplicateOf: null, invoice: invoiceItem({ id, reading: 'pending' }) }), extra: Record<string, (r: StubRequest) => Response | Promise<Response>> = {}) {
  let n = 0;
  return stubApi({
    'POST /v1/income-invoices/uploads': ({ body }) => {
      const files = (body as { files: unknown[] }).files;
      return ok(
        {
          items: files.map(() => {
            n += 1;
            return { invoice: invoiceItem({ id: `id-${n}`, status: 'PENDING_UPLOAD', reading: null }), upload: { url: `${STORAGE}/u/id-${n}`, method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2099-01-01T00:00:00Z' } };
          }),
        },
        201,
      );
    },
    'POST /v1/income-invoices/uploads/complete': ({ body }) => ok({ results: (body as { ids: string[] }).ids.map(complete) }),
    ...Object.fromEntries(Array.from({ length: 130 }, (_, i) => [`PUT /qa-bucket/u/id-${i + 1}`, () => new Response(null, { status: 200 })])),
    ...extra,
  });
}

describe('useInvoiceFiles', () => {
  it('hashes, starts under one batch, PUTs and completes, and the rows end Reading…', async () => {
    const api = inbox();
    mount();
    await act(() => sink.files!.onFiles([pdf('3381.pdf'), pdf('3382.pdf')]));
    const started = api.calls.find((c) => c.url.pathname === '/v1/income-invoices/uploads')!;
    expect((started.body as { files: { sha256: string; filename: string }[] }).files.map((f) => [f.filename, f.sha256.length])).toEqual([
      ['3381.pdf', 64],
      ['3382.pdf', 64],
    ]);
    expect(started.headers.get('Idempotency-Key')).toBeTruthy();
    expect(api.count('PUT /qa-bucket/u/id-1')).toBe(1);
    const completed = api.calls.find((c) => c.url.pathname === '/v1/income-invoices/uploads/complete')!;
    expect(completed.body).toEqual({ ids: ['id-1', 'id-2'] });
    await waitFor(() => expect(rowsText()).toEqual(['3381.pdf|reading|||', '3382.pdf|reading|||']));
  });

  it('starts 120 files as 50, 50 and 20 under one batch id, and completes each chunk once', async () => {
    const api = inbox();
    mount();
    await act(() => sink.files!.onFiles(Array.from({ length: 120 }, (_, i) => pdf(`f${i}.pdf`))));
    const starts = api.calls.filter((c) => c.url.pathname === '/v1/income-invoices/uploads');
    expect(starts.map((c) => (c.body as { files: unknown[] }).files.length)).toEqual([50, 50, 20]);
    expect(new Set(starts.map((c) => (c.body as { uploadBatchId: string }).uploadBatchId)).size).toBe(1);
    expect(api.calls.filter((c) => c.url.pathname === '/v1/income-invoices/uploads/complete')).toHaveLength(3);
  }, 20_000);

  it('refuses a file by name before any request', async () => {
    const api = inbox();
    mount();
    await act(() => sink.files!.onFiles([new File(['x'], 'notes.txt', { type: 'text/plain' })]));
    expect(api.calls).toHaveLength(0);
    expect(rowsText()).toEqual(['notes.txt|failed|notes.txt: choose a PDF, JPEG or PNG file.||']);
  });

  it('marks a duplicate, shows Checking while the scan runs, and offers Try again on a mismatch', async () => {
    inbox((id) =>
      id === 'id-1'
        ? { id, status: 'ready', reason: null, duplicateOf: 'old', invoice: invoiceItem({ id, scanStatus: 'PENDING', reading: 'pending' }) }
        : { id, status: 'refused', reason: 'UPLOAD_MISMATCH', duplicateOf: null, invoice: null },
    );
    mount();
    await act(() => sink.files!.onFiles([pdf('a.pdf'), pdf('b.pdf')]));
    await waitFor(() => expect(rowsText()).toEqual(['a.pdf|checking|||dup', "b.pdf|failed|Couldn't upload|retry|"]));
  });

  it('a failed PUT fails its row with Try again, which PUTs again and completes only that id', async () => {
    let puts = 0;
    const api = inbox(undefined, {
      'PUT /qa-bucket/u/id-1': () => {
        puts += 1;
        return new Response(null, { status: puts === 1 ? 500 : 200 });
      },
    });
    mount();
    await act(() => sink.files!.onFiles([pdf('a.pdf'), pdf('b.pdf')]));
    await waitFor(() => expect(rowsText()[0]).toBe("a.pdf|failed|Couldn't upload|retry|"));
    const key = sink.files!.rows[0]!.key;
    await act(() => sink.files!.retry(key));
    const completes = api.calls.filter((c) => c.url.pathname === '/v1/income-invoices/uploads/complete').map((c) => c.body);
    expect(completes).toEqual([{ ids: ['id-2'] }, { ids: ['id-1'] }]);
    await waitFor(() => expect(rowsText()[0]).toBe('a.pdf|reading|||'));
  });

  it('a 409 PLAN_LIMIT on start shows the notice and PUTs nothing', async () => {
    const api = stubApi({ 'POST /v1/income-invoices/uploads': () => fail(409, 'PLAN_LIMIT', { limit: 'scans', used: 12, cap: 12, nextPlan: 'solo', canUpgrade: true }) });
    mount();
    await act(() => sink.files!.onFiles([pdf('a.pdf')]));
    expect(screen.getByTestId('limit').textContent).toBe('scans:cap');
    expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('a partial complete refusal for the plan holds those uploads; Continue takes the gift and completes only them', async () => {
    let round = 0;
    const api = inbox(
      (id) => {
        if (round === 0 && id === 'id-2') return { id, status: 'refused', reason: 'PLAN_LIMIT', duplicateOf: null, invoice: null };
        return { id, status: 'ready', reason: null, duplicateOf: null, invoice: invoiceItem({ id, reading: 'pending' }) };
      },
      {
        'POST /v1/income-invoices/uploads/complete': ({ body }) => {
          const ids = (body as { ids: string[] }).ids;
          const answer = {
            results: ids.map((id) =>
              round === 0 && id === 'id-2'
                ? { id, status: 'refused', reason: 'PLAN_LIMIT', duplicateOf: null, invoice: null }
                : { id, status: 'ready', reason: null, duplicateOf: null, invoice: invoiceItem({ id, reading: 'pending' }) },
            ),
            ...(round === 0 ? { limit: { limit: 'scans', plan: 'solo', used: 200, cap: 200, nextPlan: 'business', canUpgrade: true, gift: 'available' } } : {}),
          };
          round += 1;
          return ok(answer);
        },
        'POST /v1/billing/over-cap-gift': () => ok({ meter: 'scans', graceUntil: '2027-01-01T00:00:00Z' }),
      },
    );
    mount();
    await act(() => sink.files!.onFiles([pdf('a.pdf'), pdf('b.pdf')]));
    await waitFor(() => expect(screen.getByTestId('limit').textContent).toBe('scans:gift'));
    expect(rowsText()[1]).toBe('b.pdf|held|Not uploaded: scan limit reached||');
    await act(async () => sink.files!.continueWithGift());
    await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/income-invoices/uploads/complete')).toHaveLength(2));
    expect(api.calls.filter((c) => c.url.pathname === '/v1/income-invoices/uploads/complete')[1]!.body).toEqual({ ids: ['id-2'] });
    expect(api.calls.filter((c) => c.url.pathname === '/v1/income-invoices/uploads')).toHaveLength(1);
    expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(2);
    await waitFor(() => expect(rowsText()[1]).toBe('b.pdf|reading|||'));
  });

  it('a 429 on start says so and fails the rest without sending them', async () => {
    const api = stubApi({ 'POST /v1/income-invoices/uploads': () => fail(429, 'RATE_LIMITED', null, { 'Retry-After': '30' }) });
    mount();
    await act(() => sink.files!.onFiles([pdf('a.pdf')]));
    expect((await screen.findAllByText(/Try again in \d+ s/)).length).toBeGreaterThan(0);
    expect(rowsText()[0]).toMatch(/^a\.pdf\|failed\|Too many uploads at once/);
    expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });
});
