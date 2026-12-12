import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Receivable } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { me, profile, type StubRequest } from '../../__tests__/harness';
import { CUSTOMERS, PROJECTS, receivable } from '../../pages/__tests__/fixtures';
import { MeProvider } from '../../session/me';
import { ToastProvider } from '../Toast';
import { RecordPaymentDrawer } from '../RecordPaymentDrawer';

/** MUT-1415 (AC1, AC4): Record payment on an Owed, method Cheque: one cheque rides with the settle; several are one bundle paying this entry. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));

const R = 'b1111111-1111-4111-8111-111111111111';
const C1 = CUSTOMERS[0].id;
const P1 = PROJECTS[0].id;
const BUSINESS = profile({
  writerOfRecord: null,
  isPersonalDefault: false,
  owned: true,
  type: 'BUSINESS',
  access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' },
  income: { received: true, owed: true, customer: 'optional' },
  timezone: 'Asia/Jerusalem',
});
const owed = (): Receivable => ({ ...receivable(R, C1, P1, '5000.00', 'DUE', '2026-10-15'), origin: 'ADJUSTMENT' });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stub() {
  const posts: StubRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      const request = { method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      if (url.pathname === '/v1/customers') return json({ items: CUSTOMERS, nextCursor: null });
      if (url.pathname === '/v1/projects') return json({ items: PROJECTS, nextCursor: null });
      if (method === 'GET' && url.pathname === `/v1/receivables/${R}`) return json(owed());
      if (method === 'GET' && url.pathname === '/v1/cheques') return json({ items: [], nextCursor: null });
      if (method === 'POST') {
        posts.push(request);
        return url.pathname.endsWith('/settle') ? json({ receivable: owed(), payment: {} }, 201) : json({ bundleId: 'b', payments: [], cheques: [] }, 201);
      }
      return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
    }),
  );
  return posts;
}

function renderDrawer() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onClose = vi.fn();
  const onSettled = vi.fn();
  const person = me([BUSINESS]);
  person.user.features.push('cheques');
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <MeProvider me={person}>
          <ToastProvider>
            <RecordPaymentDrawer profile={BUSINESS} receivableId={R} onClose={onClose} onSettled={onSettled} />
          </ToastProvider>
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onClose, onSettled, user: userEvent.setup() };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-14T09:00:00Z'));
  trackPortal.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openCheque(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByLabelText('Amount (ILS)');
  await user.click(within(screen.getByRole('radiogroup', { name: 'Method' })).getByRole('radio', { name: 'Cheque' }));
  await user.click(screen.getByTestId('cheque-type-it'));
}

async function fill(user: ReturnType<typeof userEvent.setup>, index: number, f: { number: string; amount: string; due: string }) {
  const line = screen.getByTestId(`cheque-line-${index}`);
  for (const [label, value] of [[/Cheque no\./, f.number], [/^Bank/, '12'], [/^Branch/, '600'], [/^Account/, '123456'], [/^Amount/, f.amount]] as const) {
    const input = within(line).getByLabelText(label);
    await user.clear(input);
    await user.type(input, value);
  }
  fireEvent.change(within(line).getByLabelText(/^Due date/), { target: { value: f.due } });
}

describe('Record payment by cheque (MUT-1415)', () => {
  it('one cheque: the amount becomes the cheque’s and the settle carries the cheque', async () => {
    const posts = stub();
    const { user, onSettled } = renderDrawer();
    await openCheque(user);
    await fill(user, 0, { number: '77', amount: '1200', due: '2026-11-20' });
    expect(screen.getByLabelText('Amount (ILS)')).toHaveValue('1200.00');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(posts[0]!.url.pathname).toBe(`/v1/receivables/${R}/settle`);
    expect(posts[0]!.body).toMatchObject({ amount: '1200.00', method: 'CHEQUE', cheque: { number: '77', bankCode: '12', branch: '600', account: '123456', maturityOn: '2026-11-20' } });
    expect(trackPortal).toHaveBeenCalledWith('cheque_recorded', expect.objectContaining({ count: 1, place: 'owed', direction: 'received' }));
  });

  it('several cheques are one bundle paying this entry, with the client and the entry named', async () => {
    const posts = stub();
    const { user, onClose, onSettled } = renderDrawer();
    await openCheque(user);
    await fill(user, 0, { number: '77', amount: '1000', due: '2026-11-20' });
    await user.click(screen.getByTestId('cheque-next'));
    await fill(user, 1, { number: '78', amount: '500', due: '2026-12-20' });
    expect(screen.getByLabelText('Amount (ILS)')).toHaveValue('1500.00');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSettled).not.toHaveBeenCalled();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url.pathname).toBe('/v1/cheque-bundles');
    expect(posts[0]!.body).toMatchObject({ customerId: C1, currency: 'ILS', receivableIds: [R] });
    expect((posts[0]!.body as { cheques: unknown[] }).cheques).toHaveLength(2);
    expect(await screen.findByText('2 cheques recorded')).toBeInTheDocument();
  });

  it('a cheque with a wrong field is refused at the field and nothing is sent', async () => {
    const posts = stub();
    const { user } = renderDrawer();
    await openCheque(user);
    await fill(user, 0, { number: '77', amount: '1200', due: '2026-11-20' });
    const branch = within(screen.getByTestId('cheque-line-0')).getByLabelText(/^Branch/);
    await user.clear(branch);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByText('The branch is 1 to 5 digits')).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });
});
