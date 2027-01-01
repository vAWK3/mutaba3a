import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HostedProfile, Receivable } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { me, profile, type StubRequest } from '../../__tests__/harness';
import { MeProvider } from '../../session/me';
import { CUSTOMERS, PROJECTS, receivable } from '../../pages/__tests__/fixtures';
import { ToastProvider } from '../Toast';
import { RecordPaymentDrawer } from '../RecordPaymentDrawer';
import { unnamedControls } from '../../__tests__/a11yNames';

vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));

/** MUT-1322 (ADR-705): withholding tax on Record payment: None, 5%, 10% or another percent; the line says what came in. */
const R = 'b1111111-1111-4111-8111-111111111111';
const C1 = CUSTOMERS[0].id;
const P1 = PROJECTS[0].id;
const access = { payments: 'read-write', capture: 'read-write', expenses: 'read-write' } as const;
const BUSINESS = profile({ writerOfRecord: null, isPersonalDefault: false, owned: true, type: 'BUSINESS', access, income: { received: true, owed: true, customer: 'optional' }, timezone: 'Asia/Jerusalem' });
const PERSONAL = profile({ writerOfRecord: null, isPersonalDefault: true, owned: true, type: 'PERSONAL', access, income: { received: true, owed: true, customer: 'optional' }, timezone: 'Asia/Jerusalem' });

const strip = (text: string | null | undefined) => (text ?? '').replace(/[⁦-⁩]/g, '');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const owed = (overrides: Partial<Receivable> = {}): Receivable => ({ ...receivable(R, C1, P1, '10000.00', 'DUE', '2026-10-15'), origin: 'ADJUSTMENT', ...overrides });

function stub() {
  const calls: StubRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      const request = { method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      calls.push(request);
      if (url.pathname === '/v1/customers') return json({ items: CUSTOMERS, nextCursor: null });
      if (url.pathname === '/v1/projects') return json({ items: PROJECTS, nextCursor: null });
      if (method === 'GET' && url.pathname === `/v1/receivables/${R}`) return json(owed());
      if (method === 'POST' && url.pathname.startsWith(`/v1/receivables/${R}/settle`)) return json({ receivable: owed({ status: 'PAID', outstanding: '0.00' }), payment: {} }, 201);
      return json({ error: { code: 'NOT_FOUND', message: 'NOT_FOUND', details: null, requestId: 'r' } }, 404);
    }),
  );
  return { posted: () => calls.filter((c) => c.method === 'POST').map((c) => c.body as Record<string, unknown>) };
}

function renderDrawer(p: HostedProfile, features: string[] = ['withholding_tax']) {
  const person = me([p]);
  person.user.features = features;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onSettled = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <MeProvider me={person}>
          <ToastProvider>
            <RecordPaymentDrawer profile={p} receivableId={R} onClose={vi.fn()} onSettled={onSettled} />
          </ToastProvider>
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onSettled, user: userEvent.setup() };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-14T09:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Record payment: withholding tax (MUT-1322)', () => {
  it('5% of 10,000 says Collected 9,500 and sends the percent; the whole amount still settles', async () => {
    const api = stub();
    const { onSettled, user } = renderDrawer(BUSINESS);
    await screen.findByLabelText('Amount (ILS)');
    expect(screen.queryByTestId('withholding-received')).toBeNull();
    await user.click(screen.getByRole('radio', { name: '5%' }));
    expect(strip(screen.getByTestId('withholding-received').textContent)).toBe('Collected ₪9,500.00');
    expect(unnamedControls()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(api.posted()[0]).toMatchObject({ amount: '10000.00', withholding: { percent: '5' } });
  });

  it('another percent is typed; one out of range blocks the save', async () => {
    const api = stub();
    const { onSettled, user } = renderDrawer(BUSINESS);
    await screen.findByLabelText('Amount (ILS)');
    await user.click(screen.getByRole('radio', { name: 'Other' }));
    const percent = screen.getByLabelText('Withholding tax percent');
    await user.type(percent, '150');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByText('Enter a percent above 0 and below 100')).toBeTruthy();
    expect(api.posted()).toEqual([]);
    await user.clear(percent);
    await user.type(percent, '7.5');
    expect(strip(screen.getByTestId('withholding-received').textContent)).toBe('Collected ₪9,250.00');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(api.posted()[0]).toMatchObject({ withholding: { percent: '7.5' } });
  });

  it('None sends nothing; a personal profile shows no withholding at all', async () => {
    const api = stub();
    const { onSettled, user } = renderDrawer(BUSINESS);
    await screen.findByLabelText('Amount (ILS)');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(api.posted()[0]).not.toHaveProperty('withholding');
  });

  it('a personal profile has no withholding field', async () => {
    stub();
    renderDrawer(PERSONAL);
    await screen.findByLabelText('Amount (ILS)');
    expect(screen.queryByTestId('withholding-field')).toBeNull();
  });

  it('without withholding_tax in /v1/me (flag off, or an older API) the control is hidden and nothing is sent', async () => {
    const api = stub();
    const { onSettled, user } = renderDrawer(BUSINESS, []);
    await screen.findByLabelText('Amount (ILS)');
    expect(screen.queryByTestId('withholding-field')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(api.posted()[0]).not.toHaveProperty('withholding');
  });

  it('MUT-2763: less than owed asks where the rest is; Withheld at source settles all of it with the difference withheld', async () => {
    const api = stub();
    const { onSettled, user } = renderDrawer(BUSINESS);
    const amount = await screen.findByLabelText('Amount (ILS)');
    expect(screen.queryByTestId('shortfall-question')).toBeNull();
    await user.clear(amount);
    await user.type(amount, '9500');
    expect(strip(screen.getByTestId('shortfall-question').textContent)).toContain('₪500.00 less than owed');
    expect(screen.getByRole('radio', { name: 'Withheld at source' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('radio', { name: 'Still to collect' }).getAttribute('aria-checked')).toBe('false');
    expect(unnamedControls()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(screen.getByText('Choose one.')).toBeTruthy();
    expect(api.posted()).toEqual([]);
    await user.click(screen.getByRole('radio', { name: 'Withheld at source' }));
    expect(screen.queryByTestId('withholding-field')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(api.posted()[0]).toMatchObject({ amount: '10000.00', withholding: { amount: '500.00' } });
  });

  it('MUT-2763: Still to collect records what came in; a changed amount asks again', async () => {
    const api = stub();
    const { onSettled, user } = renderDrawer(BUSINESS);
    const amount = await screen.findByLabelText('Amount (ILS)');
    await user.clear(amount);
    await user.type(amount, '950');
    await user.click(screen.getByRole('radio', { name: 'Withheld at source' }));
    await user.type(amount, '0');
    expect(screen.getByRole('radio', { name: 'Withheld at source' }).getAttribute('aria-checked')).toBe('false');
    await user.click(screen.getByRole('radio', { name: 'Still to collect' }));
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(api.posted()[0]).toMatchObject({ amount: '9500.00' });
    expect(api.posted()[0]).not.toHaveProperty('withholding');
  });
});
