import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ToastProvider } from '../../Toast';
import { BillPayPane } from '../BillPayPane';
import type { BillDetail, HostedProfile } from '../../../api/client';
import { handOverCheque, issuedDraftOf } from '../../cheques/chequeHandOver';
import { draftFromRead } from '../../cheques/chequeForm';

/** MUT-1424 (AC1-AC5): paying a bill by cheque. Photos read in place, the payment's amount follows the cheques, one request carries `cheques[]`. */

vi.mock('../../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../data/chequeQueries', async (original) => ({ ...(await original<typeof import('../../../data/chequeQueries')>()), useChequesOn: () => true }));

const fetchMock = vi.fn();
const PROFILE = { id: 'org-1', name: 'Firm', role: 'OWNER', timezone: 'Asia/Jerusalem', defaultCurrency: 'ILS' } as unknown as HostedProfile;
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const BILL = { id: 'bill-1', vendorId: 'v-1', vendor: 'Ramallah Print House', currency: 'ILS', amount: '100.00', vat: null, issueDate: '2026-10-05', dueDate: '2026-11-04', status: 'OPEN', paymentState: 'UNPAID', paid: '0.00', outstanding: '100.00', overdue: false, daysOverdue: 0, version: 1, payments: [], receipts: [] } as unknown as BillDetail;

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const reading = (n: number, amount: string | null, payee: string | null = 'Ramallah Print House') => ({
  readId: '11111111-1111-4111-8111-11111111111' + n,
  imageFileId: '22222222-2222-4222-8222-22222222222' + n,
  fields: { number: `00481${n}`, bankCode: '10', branch: '912', account: '165521', amount, currency: 'ILS', date: inDays(10 + n), payeeName: payee, drawerName: null },
  confidence: { number: 0.99, bankCode: 0.99, branch: 0.99, account: 0.99, amount: 0.99, date: 0.99, payeeName: 0.95 },
  aiRead: false,
  notCheque: false,
  direction: 'ISSUED',
  directionConfidence: 0.9,
  paymentAccountId: null,
  match: { customerId: null, receivableId: null },
});

let reads: unknown[] = [];
let posted: { body: Record<string, unknown> } | null = null;
let accounts: Record<string, unknown>[] = [];
let addedAccount: Record<string, unknown> | null = null;

function wrap() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <BillPayPane profile={PROFILE} bill={BILL} onBack={vi.fn()} onDone={vi.fn()} onClose={vi.fn()} onReread={vi.fn()} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

const photo = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() }));
  fetchMock.mockReset();
  posted = null;
  accounts = [];
  addedAccount = null;
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://portal.test');
    const method = (init.method ?? 'GET').toUpperCase();
    if (method === 'POST' && url.pathname === '/v1/cheques/read') return ok(reads.shift());
    if (method === 'POST' && url.pathname === '/v1/bill-payments') {
      posted = { body: JSON.parse(String(init.body)) };
      return ok({ id: 'bp-1', allocations: [], receiptAsk: { expenseIds: [] } }, 201);
    }
    if (method === 'GET' && url.pathname === '/v1/payment-accounts') return ok({ items: accounts });
    if (method === 'POST' && url.pathname === '/v1/payment-accounts') {
      addedAccount = JSON.parse(String(init.body));
      return ok({ id: 'acc-new', kind: 'BANK' }, 201);
    }
    return ok({ items: [], nextCursor: null });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Record payment by cheque', () => {
  it('shows the cheque block under the Cheque method, drop zone first and Type it last', async () => {
    const user = userEvent.setup();
    wrap();
    expect(screen.queryByTestId('cheque-block')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    expect(screen.getByTestId('cheque-block')).toHaveAttribute('data-direction', 'ISSUED');
    expect(screen.getByTestId('cheque-drop')).toBeInTheDocument();
    expect(screen.getByTestId('cheque-type-it')).toBeInTheDocument();
  });

  it('sends several cheques as cheques[] in one request, the amount the sum of them', async () => {
    reads = [reading(1, '40.00'), reading(2, '60.00')];
    const user = userEvent.setup();
    wrap();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    await user.upload(screen.getByTestId('cheque-input'), [photo('a.jpg'), photo('b.jpg')]);
    await waitFor(() => expect(screen.getByTestId('cheque-line-1')).toBeInTheDocument());
    expect(screen.getByLabelText(/^Amount \*/)).toBeDisabled();
    expect((screen.getByLabelText(/^Amount \*/) as HTMLInputElement).value).toBe('100.00');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(posted).not.toBeNull());
    const body = posted!.body as { amount: string; method: string; cheques: { number: string; amount: string; payeeName: string; imageFileId: string }[] };
    expect(body.method).toBe('CHEQUE');
    expect(body.amount).toBe('100.00');
    expect(body.cheques.map((c) => [c.number, c.amount, c.payeeName])).toEqual([['004811', '40.00', 'Ramallah Print House'], ['004812', '60.00', 'Ramallah Print House']]);
    expect(body.cheques[0]!.imageFileId).toBeTruthy();
  });

  it('warns when the cheque says another amount, and Use takes it as the payment\'s', async () => {
    reads = [reading(1, '48.60')];
    const user = userEvent.setup();
    wrap();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    await user.upload(screen.getByTestId('cheque-input'), photo('a.jpg'));
    const note = await screen.findByTestId('cheque-amount-differs');
    expect(note.textContent).toContain('The cheque says');
    await user.click(screen.getByRole('button', { name: /^Use / }));
    expect((screen.getByLabelText(/^Amount \*/) as HTMLInputElement).value).toBe('48.60');
    expect(screen.queryByTestId('cheque-amount-differs')).toBeNull();
  });

  it('warns about another payee without blocking', async () => {
    reads = [reading(1, '100.00', 'Someone Else Ltd')];
    const user = userEvent.setup();
    wrap();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    await user.upload(screen.getByTestId('cheque-input'), photo('a.jpg'));
    expect((await screen.findByTestId('cheque-payee-differs')).textContent).toContain('Someone Else Ltd');
  });

  it('offers a photo the reader says is no cheque as the receipt, and makes no cheque line', async () => {
    reads = [{ ...reading(1, '100.00'), notCheque: true, fields: { ...reading(1, '100.00').fields, number: null, bankCode: null, branch: null, account: null } }];
    const user = userEvent.setup();
    wrap();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    await user.upload(screen.getByTestId('cheque-input'), photo('receipt.jpg'));
    await user.click(await screen.findByRole('button', { name: 'Use it as the receipt' }));
    expect(screen.queryByTestId('cheque-line-0')).toBeNull();
    expect(await screen.findByText('receipt.jpg')).toBeInTheDocument();
  });

  it('refuses to save with no cheque, and keeps the draft when another method is chosen', async () => {
    reads = [reading(1, '100.00')];
    const user = userEvent.setup();
    wrap();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByText('Add the cheque')).toBeInTheDocument();
    expect(posted).toBeNull();
    await user.upload(screen.getByTestId('cheque-input'), photo('a.jpg'));
    await screen.findByTestId('cheque-line-0');
    await user.click(screen.getByRole('radio', { name: 'Cash' }));
    expect(screen.queryByTestId('cheque-block')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    expect(screen.getByTestId('cheque-line-0')).toBeInTheDocument();
  });

  it('MUT-1827: a bank account the profile does not hold yet is added as the payment is recorded, and the payment names it', async () => {
    reads = [reading(1, '100.00')];
    const user = userEvent.setup();
    wrap();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    await user.upload(screen.getByTestId('cheque-input'), photo('a.jpg'));
    await screen.findByTestId('cheque-line-0');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(addedAccount).toEqual({ kind: 'BANK', tail: '5521', bankCode: '10' });
    expect(posted!.body.paymentAccountId).toBe('acc-new');
  });

  it('MUT-1827: the account the cheque is drawn on, when the profile holds it, is named and none is added', async () => {
    accounts = [{ id: 'acc-1', kind: 'BANK', tail: '5521', bankCode: '10' }];
    reads = [reading(1, '100.00')];
    const user = userEvent.setup();
    wrap();
    await user.click(screen.getByRole('radio', { name: 'Cheque' }));
    await user.upload(screen.getByTestId('cheque-input'), photo('a.jpg'));
    await screen.findByTestId('cheque-line-0');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(addedAccount).toBeNull();
    expect(posted!.body.paymentAccountId).toBe('acc-1');
  });

  it('MUT-1827: an own cheque handed over by Record as a payment opens the pane on Cheque, read, with its amount', async () => {
    const own = draftFromRead(reading(1, '60.00') as never, 'own1', null, 'RECEIVED');
    handOverCheque({ kind: 'bill', billId: 'bill-1', draft: issuedDraftOf({ ...own, payee: 'Ramallah Print House' }) });
    wrap();
    expect(screen.getByRole('radio', { name: 'Cheque' })).toBeChecked();
    expect(await screen.findByTestId('cheque-line-0')).toBeInTheDocument();
    expect((screen.getByLabelText(/^Amount \*/) as HTMLInputElement).value).toBe('60.00');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(posted).not.toBeNull());
    const body = posted!.body as { cheques: { number: string; payeeName: string; imageFileId: string }[] };
    expect(body.cheques[0]).toMatchObject({ number: '004811', payeeName: 'Ramallah Print House' });
    expect(body.cheques[0]!.imageFileId).toBeTruthy();
  });
});
