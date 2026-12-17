import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { me, profile, type StubRequest } from '../../__tests__/harness';
import { MeProvider } from '../../session/me';
import { ToastProvider } from '../Toast';
import { IncomeCaptureDrawer } from '../IncomeCaptureDrawer';

/** MUT-1415 (AC1, AC4, AC8): Record income paid by cheque: typed cheques, one with its income, several as one bundle. */

vi.mock('../SaveMoment/useHeldCreate', () => ({
  useHeldCreate: () => async (request: { send: (options: { keepalive: boolean }) => Promise<unknown> }) => ({ outcome: 'saved', value: await request.send({ keepalive: false }) }),
}));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));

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

function stub() {
  const posts: StubRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      const request = { method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      if (method === 'GET' && url.pathname === '/v1/customers') return json({ items: [{ id: C1, name: 'Nour Studio', status: 'ACTIVE' }], nextCursor: null });
      if (method === 'GET' && url.pathname === '/v1/cheques') return json({ items: [], nextCursor: null });
      if (method === 'POST' && url.pathname === '/v1/income') {
        posts.push(request);
        return json({ id: 'i1', ...(request.body as object), status: 'UNALLOCATED', title: null, notes: null, dueDate: null, projectId: null }, 201);
      }
      if (method === 'POST' && url.pathname === '/v1/cheque-bundles') {
        posts.push(request);
        return json({ bundleId: 'b1', payments: [], cheques: [] }, 201);
      }
      return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
    }),
  );
  return posts;
}

function renderDrawer(chequesOn = true, defaultCustomerId?: string, initialMethod?: 'cheque', initialKind: 'received' | 'owed' = 'received') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onClose = vi.fn();
  const person = me([BUSINESS]);
  if (chequesOn) person.user.features.push('cheques');
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <MeProvider me={person}>
          <ToastProvider>
            <IncomeCaptureDrawer profile={BUSINESS} initialKind={initialKind} onClose={onClose} {...(defaultCustomerId ? { defaultCustomerId } : {})} {...(initialMethod ? { initialMethod } : {})} />
          </ToastProvider>
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onClose, user: userEvent.setup() };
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

async function chooseCheque(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /More details/ }));
  await user.click(within(screen.getByRole('radiogroup', { name: 'Method' })).getByRole('radio', { name: 'Cheque' }));
}

async function typeCheque(user: ReturnType<typeof userEvent.setup>, index: number, fields: { number?: string; bank?: string; branch?: string; account?: string; due?: string; amount?: string }) {
  const line = screen.getByTestId(`cheque-line-${index}`);
  const put = async (label: RegExp, value: string | undefined) => {
    if (value !== undefined) {
      const input = within(line).getByLabelText(label);
      await user.clear(input);
      await user.type(input, value);
    }
  };
  await put(/Cheque no\./, fields.number);
  await put(/^Bank/, fields.bank);
  await put(/^Branch/, fields.branch);
  await put(/^Account/, fields.account);
  if (fields.due) fireEvent.change(within(line).getByLabelText(/^Due date/), { target: { value: fields.due } });
  await put(/^Amount/, fields.amount);
}

describe('Add income opened on Cheque (`?by=cheque`, MUT-1942)', () => {
  it('opens a Received on the Cheque method with the drop zone showing, no More details click', async () => {
    stub();
    renderDrawer(true, undefined, 'cheque');
    expect(within(screen.getByRole('radiogroup', { name: 'Method' })).getByRole('radio', { name: 'Cheque' })).toBeChecked();
    expect(screen.getByTestId('cheque-drop')).toBeInTheDocument();
  });

  it('opens on Cash when CHEQUES is off', async () => {
    stub();
    const { user } = renderDrawer(false, undefined, 'cheque');
    await user.click(screen.getByRole('button', { name: /More details/ }));
    expect(within(screen.getByRole('radiogroup', { name: 'Method' })).getByRole('radio', { name: 'Cash' })).toBeChecked();
    expect(screen.queryByTestId('cheque-drop')).toBeNull();
  });

  it('keeps an Owed entry on its own method', async () => {
    stub();
    renderDrawer(true, undefined, 'cheque', 'owed');
    expect(screen.queryByTestId('cheque-drop')).toBeNull();
  });
});

describe('Record income by cheque (MUT-1415)', () => {
  it('offers Cheque only while CHEQUES is on, in the order Cash · Card · Cheque · Bank transfer', async () => {
    stub();
    const { user } = renderDrawer(true);
    await user.click(screen.getByRole('button', { name: /More details/ }));
    expect(within(screen.getByRole('radiogroup', { name: 'Method' })).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Cash', 'Card', 'Cheque', 'Bank transfer']);
  });

  it('Cheque opens on the drop zone with Type it last; the amount becomes the cheque’s, marked From the cheques', async () => {
    stub();
    const { user } = renderDrawer();
    await chooseCheque(user);
    expect(screen.getByTestId('cheque-drop')).toBeInTheDocument();
    await user.click(screen.getByTestId('cheque-type-it'));
    await typeCheque(user, 0, { amount: '1200' });
    expect(screen.getByLabelText('Amount', { selector: '#hosted-income-amount' })).toHaveValue('1200.00');
    expect(screen.getByLabelText('Amount', { selector: '#hosted-income-amount' })).toHaveAttribute('readonly');
    expect(screen.getByText('From the cheques')).toBeInTheDocument();
  });

  it('one cheque goes with its income in one POST /v1/income, and counts cheque_recorded without any value', async () => {
    const posts = stub();
    const { user, onClose } = renderDrawer();
    await chooseCheque(user);
    await user.click(screen.getByTestId('cheque-type-it'));
    await typeCheque(user, 0, { number: '4812', bank: '12', branch: '600', account: '123 456', due: '2026-11-20', amount: '1200' });
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url.pathname).toBe('/v1/income');
    expect(posts[0]!.body).toMatchObject({ kind: 'received', amount: '1200.00', method: 'CHEQUE', cheque: { number: '4812', bankCode: '12', branch: '600', account: '123456', maturityOn: '2026-11-20' } });
    expect(trackPortal).toHaveBeenCalledWith('cheque_recorded', { direction: 'received', source: 'manual', count: 1, post_dated: true, place: 'income', other_bank: false, pays_owed: false });
    const sent = JSON.stringify(trackPortal.mock.calls);
    expect(sent).not.toContain('4812');
    expect(sent).not.toContain('123456');
  });

  it('refuses a cheque with a wrong field at the field, and sends nothing', async () => {
    const posts = stub();
    const { user, onClose } = renderDrawer();
    await chooseCheque(user);
    await user.click(screen.getByTestId('cheque-type-it'));
    await typeCheque(user, 0, { number: 'abc', bank: '12', branch: '600', account: '123456', due: '2026-11-20', amount: '10' });
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    expect(await screen.findByText('The cheque number is 1 to 10 digits')).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('with no cheque added it says so, and sends nothing', async () => {
    const posts = stub();
    const { user } = renderDrawer(true, C1);
    await chooseCheque(user);
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    expect(await screen.findByText('Add the cheque')).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it('two cheques are one bundle of the client, each with its own amount, through POST /v1/cheque-bundles', async () => {
    const posts = stub();
    const { user, onClose } = renderDrawer(true, C1);
    await chooseCheque(user);
    await user.click(screen.getByTestId('cheque-type-it'));
    await typeCheque(user, 0, { number: '100', bank: '12', branch: '600', account: '123456', due: '2026-11-20', amount: '500' });
    await user.click(screen.getByTestId('cheque-next'));
    await screen.findByTestId('cheque-line-1');
    expect(within(screen.getByTestId('cheque-line-1')).getByLabelText(/Cheque no\./)).toHaveValue('101');
    await typeCheque(user, 1, { amount: '250.50' });
    expect(screen.getByLabelText('Amount', { selector: '#hosted-income-amount' })).toHaveValue('750.50');
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url.pathname).toBe('/v1/cheque-bundles');
    expect(posts[0]!.headers.get('Idempotency-Key')).toBeTruthy();
    const body = posts[0]!.body as { customerId: string; currency: string; cheques: Array<{ number: string; amount: string; maturityOn: string }> };
    expect(body.customerId).toBe(C1);
    expect(body.cheques.map((c) => [c.number, c.amount])).toEqual([['100', '500.00'], ['101', '250.50']]);
    expect(body.cheques[1]!.maturityOn).toBe('2026-12-20');
    expect(trackPortal).toHaveBeenCalledWith('cheque_recorded', expect.objectContaining({ count: 2, place: 'bundle', source: 'manual', other_bank: false, pays_owed: false }));
    // The toast is a plural key: it reads "2 cheques recorded", never empty (MUT-1825).
    expect(await screen.findByText('2 cheques recorded')).toBeInTheDocument();
  });

  it('a bundle needs a client, and says so before anything is sent', async () => {
    const posts = stub();
    const { user } = renderDrawer(true);
    await chooseCheque(user);
    await user.click(screen.getByTestId('cheque-type-it'));
    await typeCheque(user, 0, { number: '100', bank: '12', branch: '600', account: '123456', due: '2026-11-20', amount: '500' });
    await user.click(screen.getByTestId('cheque-next'));
    await typeCheque(user, 1, { amount: '250' });
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    expect(await screen.findByText('Choose a client')).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });
});
