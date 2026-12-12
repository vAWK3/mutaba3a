import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Receivable } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { profile, type StubRequest } from '../../__tests__/harness';
import { CUSTOMERS, PROJECTS, receivable } from '../../pages/__tests__/fixtures';
import { ToastProvider } from '../Toast';
import { WriteOffDrawer } from '../WriteOffDrawer';
import { WrittenOff } from '../documentFirst/WrittenOff';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));

const R = 'b1111111-1111-4111-8111-111111111111';
const C1 = CUSTOMERS[0].id;
const P1 = PROJECTS[0].id;
const PERSONAL = profile({
  writerOfRecord: null,
  isPersonalDefault: true,
  owned: true,
  type: 'PERSONAL',
  access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' },
  income: { received: true, owed: true, customer: 'optional' },
  timezone: 'Asia/Jerusalem',
});

const owed = (overrides: Partial<Receivable> = {}): Receivable => ({ ...receivable(R, C1, P1, '300.00', 'DUE', '2026-10-15'), origin: 'ADJUSTMENT', number: 'CHG-2026-0001', paid: '200.00', gross: '500.00', writtenOff: null, ...overrides }) as Receivable;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stub(routes: { bucket?: unknown; receivable?: Receivable } = {}) {
  const calls: StubRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      calls.push({ method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      if (url.pathname === '/v1/customers') return json({ items: CUSTOMERS, nextCursor: null });
      if (method === 'GET' && url.pathname === `/v1/receivables/${R}`) return json(routes.receivable ?? owed());
      if (method === 'POST' && url.pathname === `/v1/receivables/${R}/write-off`) return json({ receivable: owed({ status: 'PAID', outstanding: '0.00', writtenOff: { amount: '300.00', date: '2026-10-14', reason: null } }), taxInvoice: null });
      if (method === 'POST' && url.pathname === `/v1/receivables/${R}/undo-write-off`) return json({ receivable: owed(), reopened: '300.00' });
      if (method === 'GET' && url.pathname === '/v1/receivables/written-off') return json(routes.bucket ?? { currencies: [], items: [], nextCursor: null });
      return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
    }),
  );
  return { calls };
}

function shell(children: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>{children}</ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-14T09:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('WriteOffDrawer (MUT-1662)', () => {
  it('shows the unpaid rest, writes it off with the date and reason, then offers Undo', async () => {
    const api = stub();
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(shell(<WriteOffDrawer profile={PERSONAL} receivableId={R} onClose={onClose} />));
    const rest = await screen.findByTestId('write-off-rest');
    expect(rest.textContent).toContain('300.00');
    expect(screen.getByText('To write off')).toBeTruthy();
    expect(screen.getByText(/Paid .*200\.00.* of .*500\.00/)).toBeTruthy();
    await user.type(screen.getByLabelText('Reason (optional)'), 'Client closed');
    await user.click(screen.getByRole('button', { name: /^Write off .*300\.00/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await screen.findByText(/Written off · .*300\.00/)).toBeTruthy();
    const post = api.calls.find((c) => c.method === 'POST')!;
    expect(post.body).toEqual({ date: '2026-10-14', reason: 'Client closed' });
    expect(trackPortal).toHaveBeenCalledExactlyOnceWith('receivable_written_off', { has_tax_invoice: false, partial: true });
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname.endsWith('/undo-write-off'))).toBe(true));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('receivable_write_off_undone', { source: 'undo' }));
  });

  it('shows no tax invoice badge without one', async () => {
    stub();
    render(shell(<WriteOffDrawer profile={PERSONAL} receivableId={R} onClose={() => {}} />));
    await screen.findByTestId('write-off-rest');
    expect(screen.queryByTestId('write-off-invoiced')).toBeNull();
  });

  it('names an issued tax invoice, and only then', async () => {
    stub({ receivable: owed({ origin: 'ISSUED_DOCUMENT', taxInvoiceNumber: 1038 }) });
    render(shell(<WriteOffDrawer profile={PERSONAL} receivableId={R} onClose={() => {}} />));
    expect((await screen.findByTestId('write-off-invoiced')).textContent).toBe('Tax invoice 1038 issued');
  });
});

describe('WrittenOff row and drawer (MUT-1662)', () => {
  const bucket = {
    currencies: [{ currency: 'ILS', totalMinor: '30000', total: '300.00', count: 1, categories: [] }],
    items: [{ id: R, number: 'CHG-2026-0001', customerId: C1, amount: '300.00', currency: 'ILS', date: '2026-10-11', reason: 'Client closed', taxInvoiceNumber: 1234, version: 3 }],
    nextCursor: null,
  };

  it('is hidden while nothing is written off', async () => {
    stub();
    const { container } = render(shell(<WrittenOff profile={PERSONAL} writable open={false} onOpen={() => {}} onClose={() => {}} />));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="bucket-row-written-off"]')).toBeNull();
  });

  it('shows the totals per currency, then each item with Undo write-off', async () => {
    const api = stub({ bucket });
    const user = userEvent.setup();
    render(shell(<WrittenOff profile={PERSONAL} writable open onOpen={() => {}} onClose={() => {}} />));
    const drawer = await screen.findByTestId('bucket-drawer');
    const item = await within(drawer).findByTestId(`bucket-written-off-${R}`);
    expect(item.textContent).toContain('Written off Oct 11, 2026');
    expect(item.textContent).toContain('Tax invoice 1234 issued');
    expect(item.textContent).toContain('Client closed');
    expect(within(drawer).getByText('Items')).toBeTruthy();
    await user.click(within(item).getByTestId('written-off-undo'));
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === `/v1/receivables/${R}/undo-write-off`)).toBe(true));
  });
});
