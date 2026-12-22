import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToClearList } from '../ToClearList';
import { ToastProvider } from '../../Toast';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { HostedProfile } from '../../../api/client';

/** MUT-1424 (AC7, AC8): Expenses › To clear is the same list with the direction flipped: Cleared and Returned, what a return reopens, a closed month. */

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const PROFILE = { id: 'org-1', name: 'Firm', role: 'BOOKKEEPER', timezone: 'Asia/Jerusalem' } as unknown as HostedProfile;

const cheque = (over: Record<string, unknown>) => ({
  id: 'c1', direction: 'ISSUED', paymentId: null, billPaymentId: 'bp1', expenseId: null, number: '004812', bankCode: '10', branch: '912', account: '165521', amount: '3500.00', currency: 'ILS',
  maturityOn: '2026-12-20', postDated: true, drawerName: null, payeeName: 'Ramallah Print House', state: 'ISSUED', stateOn: '2026-12-08', toClear: true, bundleId: null, imageFileId: null, readId: null,
  version: 2, createdAt: '2026-12-08T10:00:00.000Z', counterparty: { kind: 'VENDOR', id: 'v1', name: 'Ramallah Print House' }, opens: { kind: 'BILL', id: 'b1' }, ...over,
});

let rows: unknown[] = [];
let respond: (url: string) => Response = () => json({});

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <ToClearList profileId="org-1" profile={PROFILE} direction="ISSUED" today="2026-12-08" writable from="out" />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) => Promise.resolve((init.method ?? 'GET') === 'GET' ? json({ items: rows, nextCursor: null }) : respond(String(input))));
});
afterEach(() => vi.unstubAllGlobals());

describe('To clear, issued', () => {
  it('lists the supplier, Cleared and Returned, and says Cleared? only once the due date has come', async () => {
    rows = [cheque({ id: 'c1' }), cheque({ id: 'c2', number: '004813', maturityOn: '2026-12-08' })];
    mount();
    expect(await screen.findByTestId('cheque-clear-c1')).toHaveTextContent('Cleared');
    expect(screen.getByTestId('cheque-return-c1')).toHaveTextContent('Returned');
    expect(screen.getByTestId('cheque-clearAsk-c2')).toHaveTextContent('Cleared?');
    expect(screen.getAllByText('Ramallah Print House').length).toBe(2);
  });

  it('Returned of a bill payment says the bill is open again, with Undo', async () => {
    rows = [cheque({})];
    respond = () => json({ cheque: cheque({ state: 'RETURNED', version: 3, toClear: false }), paymentStatus: 'REVERSED', reopenedReceivableIds: [], owedId: null, billId: 'b1' });
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByTestId('cheque-return-c1'));
    expect(await screen.findByText(/Cheque returned · Bill to pay again · /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('Returned of a direct expense says it is now a bill due today', async () => {
    rows = [cheque({ billPaymentId: null, expenseId: 'e1', opens: { kind: 'EXPENSE', id: 'e1' } })];
    respond = () => json({ cheque: cheque({ state: 'RETURNED', version: 3, toClear: false }), paymentStatus: 'POSTED', reopenedReceivableIds: [], owedId: null, billId: 'b9' });
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByTestId('cheque-return-c1'));
    expect(await screen.findByText(/Cheque returned · Now a bill · due /)).toBeInTheDocument();
  });

  it('a closed month refuses the return with the closed-month notice and nothing changes', async () => {
    rows = [cheque({})];
    respond = () => json({ error: { code: 'PERIOD_CLOSED', message: 'closed', details: { month: '2026-12', closedThrough: '2026-12' }, requestId: 'r' } }, 409);
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByTestId('cheque-return-c1'));
    await waitFor(() => expect(screen.getByTestId('closed-month-notice')).toBeInTheDocument());
    expect(screen.getByTestId('closed-month-notice').textContent).toContain('December 2026');
  });
});
