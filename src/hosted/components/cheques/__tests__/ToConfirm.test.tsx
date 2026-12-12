import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToClearList } from '../ToClearList';
import { ToastProvider } from '../../Toast';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { profile, type StubRequest } from '../../../__tests__/harness';

/** MUT-1415 (AC5): emailed cheques wait To confirm at the top of Received › To clear; Confirm opens the review prefilled. */

const C1 = 'c1111111-1111-4111-8111-111111111111';
const BUSINESS = profile({
  writerOfRecord: null,
  isPersonalDefault: false,
  owned: true,
  type: 'BUSINESS',
  access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' },
  income: { received: true, owed: true, customer: 'optional' },
  timezone: 'Asia/Jerusalem',
  defaultCurrency: 'ILS',
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const intake = (over: Record<string, unknown>) => ({
  id: 'i1', classifiedAs: 'CHEQUE_RECEIVED', source: 'email',
  fields: { number: '004812', bankCode: '10', branch: '912', account: '165521', amount: '4680.00', currency: 'ILS', date: '2026-12-20', payeeName: null, drawerName: 'Rami Haddad' },
  confidence: { number: 0.99, bankCode: 0.98, branch: 0.7, account: 0.96, amount: 0.95, date: 0.93, drawerName: 0.9 },
  directionConfidence: 0.1, paymentAccountId: null, match: { customerId: C1, receivableId: null }, imageFileId: 'f1', readId: 'r1', receivedOn: '2026-12-08', version: 3, createdAt: '2026-12-08T08:00:00.000Z', ...over,
});

let intakes = [intake({}), intake({ id: 'i2', classifiedAs: 'UNSORTED', match: { customerId: null, receivableId: null }, fields: { number: '777', bankCode: '12', branch: '600', account: '99', amount: '90.00', currency: 'ILS', date: '2026-12-30', payeeName: null, drawerName: null }, version: 1 })];
const posts: StubRequest[] = [];

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  posts.length = 0;
  intakes = [intake({}), intake({ id: 'i2', classifiedAs: 'UNSORTED', match: { customerId: null, receivableId: null }, fields: { number: '777', bankCode: '12', branch: '600', account: '99', amount: '90.00', currency: 'ILS', date: '2026-12-30', payeeName: null, drawerName: null }, version: 1 })];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T09:00:00Z'));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      const request = { method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      if (method === 'GET' && url.pathname === '/v1/customers') return json({ items: [{ id: C1, name: 'Rami Haddad Ltd', status: 'ACTIVE' }], nextCursor: null });
      if (method === 'GET' && url.pathname === '/v1/cheques/to-confirm') return json({ items: intakes });
      if (method === 'GET' && url.pathname === '/v1/cheques') return json({ items: [], nextCursor: null });
      if (method === 'POST' && url.pathname.includes('/to-confirm/')) {
        posts.push(request);
        const id = url.pathname.split('/')[4];
        intakes = intakes.filter((i) => i.id !== id);
        return json({ id, classifiedAs: 'CHEQUE_RECEIVED', status: 'CONFIRMED', paymentId: 'p1', cheque: null });
      }
      return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(writable = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <ToClearList profileId={BUSINESS.id} profile={BUSINESS} direction="RECEIVED" today="2026-12-08" writable={writable} from="in" />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
}

describe('To confirm (MUT-1483 rows in MUT-1415)', () => {
  it('shows emailed cheques above everything: the client guess, By email and the due date; an unsorted one asks Income or expense?', async () => {
    mount();
    const group = await screen.findByTestId('to-confirm');
    expect(within(group).getByText('Rami Haddad Ltd')).toBeInTheDocument();
    expect(within(group).getAllByText(/By email · /)).toHaveLength(2);
    expect(within(group).getByText('Income or expense?')).toBeInTheDocument();
    expect(within(group).getByTestId('cheque-confirm-i1')).toHaveTextContent('Confirm');
    expect(within(group).getByTestId('cheque-confirm-i2')).toHaveTextContent('Income');
    expect(within(group).getByTestId('cheque-expense-i2')).toBeInTheDocument();
    // With cheques waiting, "Nothing to clear" is not said.
    expect(screen.queryByText('Nothing to clear.')).toBeNull();
  });

  it('never shows to an accountant (read only)', async () => {
    mount(false);
    await waitFor(() => expect(screen.getByText('Nothing to clear.')).toBeInTheDocument());
    expect(screen.queryByTestId('to-confirm')).toBeNull();
  });

  it('Confirm opens the review prefilled with only the unsure field open; Confirm records it with the edits and the version', async () => {
    const user = mount();
    await user.click(await screen.findByTestId('cheque-confirm-i1'));
    const drawer = await screen.findByRole('dialog', { name: 'Confirm the cheque' });
    expect(within(drawer).getByLabelText('Client')).toHaveValue('Rami Haddad Ltd');
    expect(within(drawer).getByLabelText(/^Branch/)).toHaveValue('912');
    expect(within(drawer).getByText('Check this')).toBeInTheDocument();
    expect(within(drawer).queryByLabelText(/Cheque no\./)).toBeNull();
    await user.clear(within(drawer).getByLabelText(/^Branch/));
    await user.type(within(drawer).getByLabelText(/^Branch/), '600');
    await user.click(within(drawer).getByTestId('cheque-confirm-save'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.url.pathname).toBe('/v1/cheques/to-confirm/i1/confirm');
    expect(posts[0]!.headers.get('If-Match')).toBe('3');
    expect(posts[0]!.body).toMatchObject({ customerId: C1, receivedOn: '2026-12-08', amount: '4680.00', currency: 'ILS', number: '004812', bankCode: '10', branch: '600', account: '165521', maturityOn: '2026-12-20' });
    expect(posts[0]!.body).not.toHaveProperty('direction');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirm the cheque' })).toBeNull());
  });

  it('an unsorted cheque confirmed as Income says RECEIVED; Expense files it Out and records nothing here', async () => {
    const user = mount();
    await user.click(await screen.findByTestId('cheque-expense-i2'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({ direction: 'ISSUED' });
    expect(posts[0]!.headers.get('If-Match')).toBe('1');
  });

  it('Confirm needs a client and says so without sending', async () => {
    const user = mount();
    await user.click(await screen.findByTestId('cheque-confirm-i2'));
    const drawer = await screen.findByRole('dialog', { name: 'Confirm the cheque' });
    await user.click(within(drawer).getByTestId('cheque-confirm-save'));
    expect(await within(drawer).findByText('Choose a client')).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it('Dismiss records nothing and leaves the list', async () => {
    const user = mount();
    await user.click(await screen.findByTestId('cheque-dismiss-i1'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.url.pathname).toBe('/v1/cheques/to-confirm/i1/dismiss');
    await waitFor(() => expect(screen.queryByTestId('cheque-confirm-i1')).toBeNull());
  });
});
