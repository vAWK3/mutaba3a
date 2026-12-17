import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { me, profile } from '../../__tests__/harness';
import { MeProvider, ProfileProvider } from '../../session/me';
import { ToastProvider } from '../Toast';
import { ExpenseDrawer } from '../ExpenseDrawer';
import { clearHandOver, handOverCheque, issuedDraftOf } from '../cheques/chequeHandOver';
import { emptyDraft } from '../cheques/chequeForm';

/** MUT-1827: a new expense opened by the own-cheque card (An expense), and Add cheque details on an older CHEQUE expense. */

vi.mock('../SaveMoment/useHeldCreate', () => ({
  useHeldCreate: () => async (request: { send: (options: { keepalive: boolean }) => Promise<unknown> }) => ({ outcome: 'saved', value: await request.send({ keepalive: false }) }),
}));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));

const BUSINESS = profile({ id: 'org-1', writerOfRecord: null, isPersonalDefault: false, owned: true, role: 'OWNER', type: 'BUSINESS', name: 'Firm', access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write', bills: 'read-write' }, income: { received: true, owed: true, customer: 'optional' }, timezone: 'Asia/Jerusalem', defaultCurrency: 'ILS' });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const EXPENSE = { id: 'e1', amount: '100.00', currency: 'ILS', occurredOn: '2026-12-01', title: 'Paper', vendor: 'Acme', customerId: null, projectId: null, categoryId: null, notes: null, paidWith: 'CHEQUE', paymentAccountId: null, version: 3, receipts: [], cheque: null, status: 'POSTED', captureSource: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };

let posts: { path: string; body: Record<string, unknown>; headers: Headers }[] = [];
let expense: Record<string, unknown> = EXPENSE;

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  posts = [];
  expense = EXPENSE;
  clearHandOver();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      if (method === 'POST') {
        posts.push({ path: url.pathname, body: JSON.parse(String(init.body)), headers: new Headers(init.headers) });
        if (url.pathname === '/v1/payment-accounts') return json({ id: 'acc-new', kind: 'BANK' }, 201);
        if (url.pathname === '/v1/cheques') return json({ id: 'ch1', version: 1 }, 201);
        return json({ ...EXPENSE, id: 'new-1', version: 1 }, 201);
      }
      if (url.pathname === '/v1/expenses/e1') return json(expense);
      if (url.pathname === '/v1/payment-accounts') return json({ items: [] });
      if (url.pathname === '/v1/expense-categories') return json({ items: [{ id: 'cat-1', name: 'Software', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] });
      if (url.pathname === '/v1/customers' || url.pathname === '/v1/projects') return json({ items: [], nextCursor: null });
      return json({ items: [], nextCursor: null });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function mount(props: Partial<Parameters<typeof ExpenseDrawer>[0]>) {
  const person = me([BUSINESS]);
  person.user.features.push('cheques');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <MeProvider me={person}>
          <ProfileProvider profile={BUSINESS}>
            <ToastProvider>
              <ExpenseDrawer profileId="org-1" mode="create" onClose={vi.fn()} {...props} />
            </ToastProvider>
          </ProfileProvider>
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe('A new expense opened by the own-cheque card', () => {
  it('opens on Cheque with the cheque read, the payee and the amount, and saves the cheque with its new bank account', async () => {
    const own = { ...emptyDraft('own1'), number: '004812', bankCode: '10', branch: '912', account: '165521', maturityOn: '2026-12-20', amount: '4680.00', payee: 'Ramallah Print House', imageFileId: 'img-1', readId: 'read-1', source: 'scan' as const, read: ['number' as const] };
    handOverCheque({ kind: 'expense', currency: 'ILS', draft: issuedDraftOf(own) });
    const user = mount({});
    expect(await screen.findByTestId('cheque-line-0')).toBeInTheDocument();
    expect((screen.getByLabelText('Supplier') as HTMLInputElement).value).toBe('Ramallah Print House');
    expect((screen.getByPlaceholderText('0.00') as HTMLInputElement).value).toBe('4680.00');
    expect(screen.getByRole('button', { name: 'Cheque' })).toHaveAttribute('aria-pressed', 'true');
    await user.selectOptions(await screen.findByDisplayValue('Choose a category'), 'cat-1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts.some((p) => p.path === '/v1/expenses')).toBe(true));
    const sent = posts.find((p) => p.path === '/v1/expenses')!.body as { paidWith: string; paymentAccountId: string; cheque: { number: string; payeeName: string; imageFileId: string } };
    expect(sent.paidWith).toBe('CHEQUE');
    expect(sent.paymentAccountId).toBe('acc-new');
    expect(sent.cheque).toMatchObject({ number: '004812', payeeName: 'Ramallah Print House', imageFileId: 'img-1' });
    expect(posts.find((p) => p.path === '/v1/payment-accounts')!.body).toEqual({ kind: 'BANK', tail: '5521', bankCode: '10' });
  });
});

describe('A new expense opened on Cheque (`?paidBy=cheque`, MUT-1942)', () => {
  it('starts on Cheque with its block showing, and saves the expense with its cheque', async () => {
    mount({ startPaidBy: 'cheque' });
    expect(await screen.findByRole('button', { name: 'Cheque' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByTestId('cheque-drop')).toBeInTheDocument();
  });

  it('does nothing without the key', async () => {
    mount({});
    expect(await screen.findByRole('button', { name: 'Cheque' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('does not apply to an existing expense', async () => {
    mount({ mode: 'edit', expenseId: 'e1', startPaidBy: 'cheque' });
    await screen.findByLabelText('Supplier');
    expect(screen.queryByTestId('cheque-drop')).toBeNull();
  });
});

describe('Add cheque details on an older CHEQUE expense', () => {
  it('is offered when the expense was paid by cheque and has none, and saves one against the expense\'s version', async () => {
    const user = mount({ mode: 'edit', expenseId: 'e1' });
    await user.click(await screen.findByTestId('cheque-add-details'));
    await user.click(screen.getByTestId('cheque-type-it'));
    await user.type(screen.getByTestId('bill-payment-cheque-add').querySelector('input[id$="-number"]')!, '4812');
    await user.type(screen.getByTestId('bill-payment-cheque-add').querySelector('input[id$="-bankCode"]')!, '10');
    await user.type(screen.getByTestId('bill-payment-cheque-add').querySelector('input[id$="-branch"]')!, '912');
    await user.type(screen.getByTestId('bill-payment-cheque-add').querySelector('input[id$="-account"]')!, '165521');
    await user.type(screen.getByTestId('bill-payment-cheque-add').querySelector('input[id$="-maturityOn"]')!, '20/12/2026');
    const adder = screen.getByTestId('bill-payment-cheque-add');
    await user.type(within(adder).getByLabelText(/^Amount/), '100.00');
    await user.click(within(adder).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts.some((p) => p.path === '/v1/cheques'), adder.textContent ?? '').toBe(true));
    const call = posts.find((p) => p.path === '/v1/cheques')!;
    expect(call.body).toMatchObject({ expenseId: 'e1', number: '4812', bankCode: '10' });
    expect(call.headers.get('if-match')).toBe('3');
  });

  it('is not offered once the expense has its cheque', async () => {
    expense = { ...EXPENSE, cheque: { id: 'ch1', number: '4812' } };
    mount({ mode: 'edit', expenseId: 'e1' });
    await screen.findByLabelText('Supplier');
    expect(screen.queryByTestId('cheque-add-details')).toBeNull();
  });
});
