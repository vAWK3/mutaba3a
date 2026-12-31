import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { profile, type StubRequest } from '../../__tests__/harness';
import { receivable } from '../../pages/__tests__/fixtures';
import { ToastProvider } from '../Toast';
import { IncomeCaptureDrawer } from '../IncomeCaptureDrawer';
import type { HostedProfile } from '../../api/client';

// Add income on a Malafat firm whose money MTB3A owns (MUT-1894 step 6, MUT-2786, MUT-2560).

vi.mock('../SaveMoment/useHeldCreate', () => ({
  useHeldCreate: () => async (request: { send: (options: { keepalive: boolean }) => Promise<unknown> }) => ({ outcome: 'saved', value: await request.send({ keepalive: false }) }),
}));

const C1 = 'c1111111-1111-4111-8111-111111111111';
const FIRM = profile({
  writerOfRecord: null,
  managedInMalafat: true,
  moneyInMtb3a: true,
  owned: true,
  role: 'OWNER',
  type: 'BUSINESS',
  access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write', customers: 'read-write' } as HostedProfile['access'],
  income: { received: true, owed: true, customer: 'optional', owedNeedsMatter: false },
  defaultCurrency: 'ILS',
});
const installment = { ...receivable('r1', C1, 'p1', '100.00', 'DUE'), title: 'First installment', origin: 'INSTALLMENT' };
const LOOKALIKE = { id: 'pay-1', number: 'P-1', amount: '100.00', withheld: '0.00', unallocated: '100.00', currency: 'ILS', receivedOn: '2026-12-20', method: 'BANK', customer: null, project: null, recordedIn: 'MALAFAT', onStatement: false, document: null, version: 3 };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stub({ lookalikes = [] as unknown[], owed = [] as unknown[], lookalikesDown = false } = {}) {
  const sent: StubRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      const request = { method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      if (method !== 'GET' || url.pathname.endsWith('/lookalikes')) sent.push(request);
      if (url.pathname === '/v1/customers') return json({ items: [{ id: C1, name: 'Nour Studio', status: 'ACTIVE' }], nextCursor: null });
      if (url.pathname === '/v1/projects') return json({ items: [], nextCursor: null });
      if (method === 'GET' && url.pathname === '/v1/receivables') return json({ items: owed.filter((r) => (r as { origin: string }).origin === url.searchParams.get('origin')), nextCursor: null });
      if (url.pathname === '/v1/payments/lookalikes') return lookalikesDown ? json({ error: { code: 'INTERNAL', message: 'x', details: null, requestId: 'r' } }, 500) : json({ items: lookalikes });
      if (url.pathname === '/v1/receivables/settle') return json({ payment: { id: 'pay-2', amount: '60.00', currency: 'ILS' }, receivables: [installment], issues: [] }, 201);
      if (url.pathname === '/v1/income') return json({ id: 'pay-3', kind: 'received', amount: '100.00', currency: 'ILS', customerId: null, projectId: null }, 201);
      if (url.pathname === '/v1/payments/pay-1/apply') return json({ payment: { id: 'pay-1' }, receivables: [installment], issues: [] });
      if (method === 'PUT' && url.pathname === '/v1/payments/pay-1/client') return json({ id: 'pay-1' });
      return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
    }),
  );
  return sent;
}

function open(props: { customer?: boolean } = {}) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <ToastProvider>
          <IncomeCaptureDrawer profile={FIRM} initialKind="received" {...(props.customer ? { defaultCustomerId: C1 } : {})} onClose={onClose} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onClose, user: userEvent.setup() };
}

const save = () => screen.getByRole('button', { name: 'Save income' });
const posts = (sent: StubRequest[], path: string) => sent.filter((r) => r.method !== 'GET' && r.url.pathname === path);

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Add income on a Malafat firm whose money MTB3A owns', () => {
  it('asks for the client, and takes none only through Skip', async () => {
    const sent = stub();
    const { user, onClose } = open();
    await user.type(screen.getByLabelText('Amount'), '100');
    await user.click(save());
    expect(await screen.findByText('Choose a client', { selector: '.form-error' })).toBeInTheDocument();
    expect(posts(sent, '/v1/income')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Skip (private sale)' }));
    expect(screen.getByTestId('income-private-sale')).toHaveTextContent('Private sale');
    await user.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts(sent, '/v1/income')[0]!.body).toMatchObject({ kind: 'received', amount: '100.00', skipCustomer: true });
  });

  it('pays the client’s installment, in one request, and issues nothing unasked', async () => {
    const sent = stub({ owed: [installment] });
    const { user, onClose } = open({ customer: true });
    await user.type(screen.getByLabelText('Amount'), '60');
    const row = await screen.findByTestId('settle-client-row');
    expect(within(row).getByRole('checkbox', { name: 'First installment' })).toBeChecked();
    await user.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts(sent, '/v1/receivables/settle')[0]!.body).toMatchObject({ customerId: C1, allocations: [{ receivableId: 'r1', amount: '60.00' }], issue: false });
    expect(posts(sent, '/v1/income')).toHaveLength(0);
  });

  it('more than is owed covers nothing by itself, and is not saved against an entry it exceeds', async () => {
    const sent = stub({ owed: [installment] });
    const { user, onClose } = open({ customer: true });
    await user.type(screen.getByLabelText('Amount'), '150');
    const box = within(await screen.findByTestId('settle-client-row')).getByRole('checkbox');
    expect(box).not.toBeChecked();
    await user.click(box);
    await user.click(save());
    expect(await screen.findByText(/more than the selected entries owe/)).toBeInTheDocument();
    expect(sent.filter((r) => r.method !== 'GET')).toHaveLength(0);
    await user.click(box);
    await user.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts(sent, '/v1/income')[0]!.body).toMatchObject({ amount: '150.00', customerId: C1 });
  });

  it('Same payment saves nothing new and gives the recorded one its client', async () => {
    const sent = stub({ lookalikes: [LOOKALIKE] });
    const { user, onClose } = open({ customer: true });
    await user.type(screen.getByLabelText('Amount'), '100');
    await user.click(save());
    const question = await screen.findByTestId('lookalike-question');
    expect(question).toHaveTextContent('Already recorded?');
    expect(question).toHaveTextContent('No client');
    expect(question).toHaveTextContent('From Malafat');
    await user.click(within(question).getByRole('button', { name: 'Same payment' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const link = posts(sent, '/v1/payments/pay-1/client')[0]!;
    expect(link.body).toEqual({ customerId: C1 });
    expect(posts(sent, '/v1/income')).toHaveLength(0);
  });

  it('Same payment pays the entries ticked with the recorded one', async () => {
    const sent = stub({ lookalikes: [LOOKALIKE], owed: [installment] });
    const { user, onClose } = open({ customer: true });
    await user.type(screen.getByLabelText('Amount'), '100');
    expect(within(await screen.findByTestId('settle-client-row')).getByRole('checkbox')).toBeChecked();
    await user.click(save());
    await user.click(within(await screen.findByTestId('lookalike-question')).getByRole('button', { name: 'Same payment' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts(sent, '/v1/payments/pay-1/apply')[0]!.body).toEqual({ allocations: [{ receivableId: 'r1', amount: '100.00' }], issue: false });
    expect(posts(sent, '/v1/receivables/settle')).toHaveLength(0);
  });

  it.each([
    ['only what it has left', '95.00', [{ allocations: [{ receivableId: 'r1', amount: '95.00' }], issue: false }]],
    ['nothing once it is all used', '0.00', []],
  ])('Same payment puts %s on the entries ticked', async (_what, unallocated, applied) => {
    const sent = stub({ lookalikes: [{ ...LOOKALIKE, unallocated }], owed: [installment] });
    const { user, onClose } = open({ customer: true });
    await user.type(screen.getByLabelText('Amount'), '100');
    expect(within(await screen.findByTestId('settle-client-row')).getByRole('checkbox')).toBeChecked();
    await user.click(save());
    await user.click(within(await screen.findByTestId('lookalike-question')).getByRole('button', { name: 'Same payment' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts(sent, '/v1/payments/pay-1/apply').map((p) => p.body)).toEqual(applied);
  });

  it('Different payment saves it; a changed amount asks again', async () => {
    const sent = stub({ lookalikes: [LOOKALIKE] });
    const { user, onClose } = open({ customer: true });
    await user.type(screen.getByLabelText('Amount'), '100');
    await user.click(save());
    await screen.findByTestId('lookalike-question');
    await user.type(screen.getByLabelText('Amount'), '0');
    expect(screen.queryByTestId('lookalike-question')).not.toBeInTheDocument();
    await user.click(save());
    await screen.findByTestId('lookalike-question');
    expect(posts(sent, '/v1/income')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Different payment' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts(sent, '/v1/income')).toHaveLength(1);
  });

  it('saves as usual when the question can’t be asked', async () => {
    const sent = stub({ lookalikesDown: true });
    const { user, onClose } = open({ customer: true });
    await user.type(screen.getByLabelText('Amount'), '100');
    await user.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts(sent, '/v1/income')).toHaveLength(1);
  });
});
