import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToClearList } from '../ToClearList';
import { ToastProvider } from '../../Toast';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-1415 (AC6): the To clear list: order, tags, one-tap actions, Undo, read only. */

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const cheque = (over: Record<string, unknown>) => ({
  id: 'c1', direction: 'RECEIVED', paymentId: 'p1', billPaymentId: null, expenseId: null, number: '004811', bankCode: '10', branch: '912', account: '1655521', amount: '4500.00', currency: 'ILS',
  maturityOn: '2026-12-08', postDated: false, drawerName: 'Rami Haddad', payeeName: null, state: 'DEPOSITED', stateOn: '2026-12-01', toClear: true, bundleId: null, imageFileId: null, readId: null,
  version: 2, createdAt: '2026-12-01T10:00:00.000Z', counterparty: { kind: 'CUSTOMER', id: 'k1', name: 'Rami Haddad' }, opens: { kind: 'PAYMENT', id: 'p1' }, ...over,
});

const ROWS = [
  cheque({ id: 'c1' }),
  cheque({ id: 'c2', number: '004812', state: 'IN_HAND', maturityOn: '2027-01-08', amount: '4500.00', counterparty: { kind: 'CUSTOMER', id: 'k2', name: 'Olive Press' }, version: 1 }),
];

function mount(props: Partial<React.ComponentProps<typeof ToClearList>> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <ToClearList profileId="org-1" direction="RECEIVED" today="2026-12-08" writable from="in" {...props} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST').map(([url, init]) => ({ url: String(url), headers: (init as RequestInit).headers as Record<string, string> }));

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (url.includes('/return-reasons')) return Promise.resolve(json({ source: 'BoI', versionDate: '2024-01-01', items: [{ code: '2', labels: { ar: 'رصيد غير كاف', en: 'Insufficient funds', he: 'אין כיסוי' }, common: true, hidden: false }, { code: '9', labels: { ar: 'توقيع مختلف', en: 'Signature differs', he: 'חתימה שונה' }, common: false, hidden: false }, { code: '14', labels: { ar: 'شيك قديم', en: 'Stale cheque', he: 'שיק מיושן' }, common: false, hidden: false }] }));
    if ((init.method ?? 'GET') === 'GET') return Promise.resolve(json({ items: ROWS, nextCursor: null }));
    if (url.endsWith('/bounce')) return Promise.resolve(json({ cheque: cheque({ id: 'c1', state: 'BOUNCED', version: 3, toClear: false }), paymentStatus: 'REVERSED', reopenedReceivableIds: ['r1'], owedId: null, billId: null }));
    if (url.endsWith('/undo-deposit')) return Promise.resolve(json({ cheque: cheque({ id: 'c2', state: 'IN_HAND', version: 3 }), paymentStatus: 'POSTED', reopenedReceivableIds: [], owedId: null, billId: null }));
    if (url.endsWith('/undo-bounce')) return Promise.resolve(json({ cheque: cheque({ id: 'c1', state: 'DEPOSITED', version: 4 }), paymentStatus: 'POSTED', reopenedReceivableIds: [], owedId: null, billId: null }));
    return Promise.resolve(json({ cheque: cheque({ id: 'c2', state: 'DEPOSITED', version: 2 }), paymentStatus: 'POSTED', reopenedReceivableIds: [], owedId: null, billId: null }));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('ToClearList', () => {
  it('groups by due date (past due first, then later), tags what is due, and sums per currency', async () => {
    mount();
    const due = await screen.findByRole('table', { name: 'Due · past due' });
    expect(within(due).getByText('Rami Haddad')).toBeInTheDocument();
    expect(within(due).getByText('Due today')).toBeInTheDocument();
    const later = screen.getByRole('table', { name: 'Later' });
    expect(within(later).getByText('Olive Press')).toBeInTheDocument();
    expect(within(later).queryByText('Due today')).toBeNull();
    expect(screen.getByTestId('to-clear-sum')).toHaveTextContent('9,000');
    expect(fetchMock.mock.calls[0]![0]).toContain('/v1/cheques?');
    expect(String(fetchMock.mock.calls[0]![0])).toContain('toClear=true');
  });

  it('offers Cleared? on a deposited cheque past due and Deposited on one in hand, never the other way round', async () => {
    mount();
    expect(await screen.findByTestId('cheque-clearAsk-c1')).toHaveTextContent('Cleared?');
    expect(screen.getByTestId('cheque-bounce-c1')).toBeInTheDocument();
    expect(screen.getByTestId('cheque-deposit-c2')).toHaveTextContent('Deposited');
    expect(screen.queryByTestId('cheque-clearAsk-c2')).toBeNull();
  });

  it('Bounced opens the return drawer, waits for a reason, then posts it with the cheque’s version in If-Match, and Undo sends undo-bounce', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByTestId('cheque-bounce-c1'));
    await user.click(await screen.findByTestId('bounce-save'));
    expect(posts()).toHaveLength(0);
    await user.click(await screen.findByTestId('bounce-reason-2'));
    await user.type(screen.getByTestId('bounce-fee'), '25');
    await user.click(screen.getByTestId('bounce-save'));
    await waitFor(() => expect(screen.getByText('Marked as bounced')).toBeInTheDocument());
    expect(posts()[0]!.url).toContain('/v1/cheques/c1/bounce');
    expect(posts()[0]!.headers['If-Match']).toBe('2');
    expect(JSON.parse(String(fetchMock.mock.calls.find(([u, i]) => String(u).endsWith('/bounce') && (i as RequestInit).method === 'POST')![1].body))).toMatchObject({ returnReasonCode: '2', bankFee: { amount: '25', currency: 'ILS', saveAsExpense: true } });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(posts().length).toBe(2));
    expect(posts()[1]!.url).toContain('/v1/cheques/c1/undo-bounce');
    expect(posts()[1]!.headers['If-Match']).toBe('3');
  });

  it('More reasons has a search box that narrows the rest (MUT-2216)', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByTestId('cheque-bounce-c1'));
    await user.click(await screen.findByTestId('bounce-more'));
    expect(screen.getByTestId('bounce-reason-9')).toBeInTheDocument();
    expect(screen.getByTestId('bounce-reason-14')).toBeInTheDocument();
    await user.type(screen.getByTestId('bounce-search'), 'stale');
    expect(screen.queryByTestId('bounce-reason-9')).toBeNull();
    expect(screen.getByTestId('bounce-reason-14')).toBeInTheDocument();
    await user.clear(screen.getByTestId('bounce-search'));
    await user.type(screen.getByTestId('bounce-search'), 'zzz');
    expect(screen.getByText('No reason found')).toBeInTheDocument();
  });

  it('Deposited acts at once with no confirm step, and Undo sends undo-deposit (MUT-1825)', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByTestId('cheque-deposit-c2'));
    await waitFor(() => expect(screen.getByText(/Cheque .*004812.* deposited/)).toBeInTheDocument());
    expect(posts()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(posts().length).toBe(2));
    expect(posts()[1]!.url).toContain('/v1/cheques/c2/undo-deposit');
    expect(posts()[1]!.headers['If-Match']).toBe('2');
  });

  it('read only (an accountant): the rows show and no action does', async () => {
    mount({ writable: false });
    await screen.findByRole('table', { name: 'Due · past due' });
    expect(screen.queryByTestId('cheque-bounce-c1')).toBeNull();
  });

  it('says Nothing to clear when there is none', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ items: [], nextCursor: null })));
    mount();
    expect(await screen.findByText('Nothing to clear.')).toBeInTheDocument();
  });

  it('a stale version asks for a reload instead of failing silently', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((_input: RequestInfo | URL, init: RequestInit = {}) =>
      Promise.resolve((init.method ?? 'GET') === 'GET' ? json({ items: ROWS, nextCursor: null }) : json({ error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_MISMATCH' }, requestId: 'r' } }, 409)),
    );
    mount();
    await user.click(await screen.findByTestId('cheque-deposit-c2'));
    expect(await screen.findByText('The cheque changed · reload')).toBeInTheDocument();
  });
});
