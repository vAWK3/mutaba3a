import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Currency, Payment, Receivable } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { profile, type StubRequest } from '../../__tests__/harness';
import { CUSTOMERS, PROJECTS, payment, receivable } from '../../pages/__tests__/fixtures';
import { useSavedFlashStore } from '../../../lib/savedFlashStore';
import { ToastProvider } from '../Toast';
import { SettleClientDrawer, type SettleClientDrawerProps } from '../SettleClientDrawer';

/** MUT-412: money received earlier as a source in the Record payment drawer (apply mode, MUT-1015's route). */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));
const issuing = vi.hoisted(() => ({ value: { canIssue: false, defaultPreference: 'ON_PAYMENT' as string } }));
vi.mock('../../data/issuedQueries', () => ({ useIssueWithPayment: () => issuing.value, useIssueAfterSave: () => ({ offer: true, exempt: false, defaultPreference: 'ON_PAYMENT' }) }));

const C1 = CUSTOMERS[0].id;
const P1 = PROJECTS[0].id;
const A = 'a1111111-1111-4111-8111-111111111111';
const B = 'a2222222-2222-4222-8222-222222222222';
const C = 'a3333333-3333-4333-8333-333333333333';
const T = 'a6666666-6666-4666-8666-666666666666';
const MONEY = 'c1111111-1111-4111-8111-111111111111';
const MONEY_2 = 'c2222222-2222-4222-8222-222222222222';
const USD = 'c3333333-3333-4333-8333-333333333333';

const BUSINESS = profile({
  writerOfRecord: null,
  owned: true,
  type: 'BUSINESS',
  access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' },
  income: { received: true, owed: true, customer: 'optional' },
  timezone: 'Asia/Jerusalem',
});

const entry = (id: string, title: string, outstanding: string, dueDate: string, overrides: Partial<Receivable> = {}): Receivable => ({
  ...receivable(id, C1, P1, outstanding, 'DUE', dueDate),
  origin: 'ADJUSTMENT',
  postingDate: dueDate,
  title,
  ...overrides,
});
const OCT = entry(A, 'October fees', '3000.00', '2026-09-30');
const NOV = entry(B, 'Annual reports', '2000.00', '2026-10-31');
const DEC = entry(C, 'November fees', '3000.00', '2026-11-30');
const TAXED = entry(T, 'Invoice 17', '900.00', '2026-10-01', { origin: 'ISSUED_DOCUMENT' });

const money = (id: string, unallocated: string, receivedOn: string, overrides: Partial<Payment> = {}): Payment => ({
  ...payment(id, 'PAY-1'),
  origin: 'capture',
  amount: unallocated,
  allocated: '0.00',
  unallocated,
  allocationState: 'unallocated',
  allocations: [],
  receivedOn,
  ...overrides,
});

const strip = (text: string | null | undefined) => (text ?? '').replace(/[⁦-⁩]/g, '');
/** Amounts carry bidi isolates; match names without them. */
const named = (pattern: RegExp) => (name: string) => pattern.test(strip(name));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, details?: unknown) => json({ error: { code, message: code, details: details ?? null, requestId: 'req-1' } }, status);

interface Routes {
  owed?: () => Receivable[];
  taxed?: () => Receivable[];
  received?: () => Payment[];
  apply?: (request: StubRequest) => Response | Promise<Response>;
}

const applied = (request: StubRequest, issues: unknown[] = []) => {
  const allocations = (request.body as { allocations: Array<{ receivableId: string }> }).allocations;
  return json({ payment: { id: MONEY }, receivables: allocations.map((a) => [OCT, NOV, DEC].find((r) => r.id === a.receivableId)), issues }, 201);
};

function stub({ owed = () => [DEC, OCT, NOV], taxed = () => [], received = () => [money(MONEY, '5000.00', '2026-11-28')], apply = (r) => applied(r) }: Routes = {}) {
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
      if (method === 'GET' && url.pathname === '/v1/receivables') return json({ items: url.searchParams.get('origin') === 'ISSUED_DOCUMENT' ? taxed() : owed(), nextCursor: null });
      if (method === 'GET' && url.pathname === '/v1/payments') {
        const state = url.searchParams.get('allocationState');
        return json({ items: received().filter((p) => p.allocationState === state), nextCursor: null });
      }
      if (method === 'POST' && url.pathname === `/v1/payments/${MONEY}/apply`) return apply(request);
      return fail(404, 'NOT_FOUND');
    }),
  );
  return { calls, posts: () => calls.filter((c) => c.method === 'POST') };
}

function open(props: Partial<SettleClientDrawerProps> = {}) {
  const handlers = { onClose: vi.fn(), onSaved: vi.fn(), onRecordExtra: vi.fn(), onIssueReceipt: vi.fn(), onCurrencyChange: vi.fn(), onSourceChange: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <ToastProvider>
          <SettleClientDrawer profile={BUSINESS} customerId={C1} currency={'ILS' as Currency} currencies={['ILS']} applyPaymentId={MONEY} {...handlers} {...props} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), ...handlers };
}

const rows = () => screen.getAllByTestId('settle-client-row');
const outcomes = () => screen.getAllByTestId('settle-client-outcome').map((o) => strip(o.textContent));
const live = () => strip(screen.getByTestId('settle-client-live').textContent);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  issuing.value = { canIssue: false, defaultPreference: 'ON_PAYMENT' };
  trackPortal.mockClear();
  useSavedFlashStore.getState().clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('SettleClientDrawer, apply mode (MUT-412)', () => {
  it('shows the money as the amount, not editable, with its date; no date or method; entries oldest first', async () => {
    stub();
    open();
    await screen.findAllByTestId('settle-client-row');
    expect(strip(screen.getByRole('heading', { level: 2 }).textContent)).toBe('Apply received money');
    expect(strip(screen.getByTestId('settle-apply-amount').textContent)).toBe('₪5,000.00 · Received Nov 28, 2026');
    expect(document.querySelector('input[type="text"]')).toBeNull();
    expect(screen.queryByLabelText('Received on')).toBeNull();
    expect(rows().map((r) => within(r).getByRole('checkbox').getAttribute('id'))).toEqual([A, B, C].map((id) => `hosted-settle-row-${id}`));
    expect(outcomes()).toEqual(['Received in full', 'Received in full', 'Not reached']);
  });

  it('applies to the oldest entries and leaves the rest unapplied; the live line says so', async () => {
    stub({ owed: () => [OCT, NOV, DEC], received: () => [money(MONEY, '1500.00', '2026-11-28')] });
    open();
    await screen.findAllByTestId('settle-client-row');
    expect(outcomes()).toEqual(['₪1,500.00 now · ₪1,500.00 still owed', 'Not reached', 'Not reached']);
    expect(screen.getByRole('button', { name: named(/Apply ₪1,500\.00/) })).toBeEnabled();
  });

  it('shows what stays unapplied when the entries owe less than the money', async () => {
    stub({ owed: () => [OCT], received: () => [money(MONEY, '5000.00', '2026-11-28')] });
    open();
    await screen.findAllByTestId('settle-client-row');
    expect(live()).toBe('₪2,000.00 stays unapplied');
    expect(screen.getByRole('button', { name: named(/Apply ₪3,000\.00/) })).toBeEnabled();
  });

  it('Save posts the split to /apply with an Idempotency-Key, counts only the entries, toasts and closes', async () => {
    const { posts } = stub({ owed: () => [OCT], received: () => [money(MONEY, '5000.00', '2026-11-28')] });
    const { user, onSaved } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(screen.getByRole('button', { name: named(/Apply ₪3,000\.00/) }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const [post] = posts();
    expect(post!.headers.get('Idempotency-Key')).toBeTruthy();
    expect(post!.body).toEqual({ allocations: [{ receivableId: A, amount: '3000.00' }], offerAfterSaving: true });
    expect(trackPortal).toHaveBeenCalledWith('payment_applied', { entries: 1, surface: 'portal' });
    expect(await screen.findByText(/Applied · .*3,000\.00.* · 1 entry/)).toBeInTheDocument();
    expect(useSavedFlashStore.getState().pending).toMatchObject({ kind: 'owed', ids: [MONEY] });
  });

  it('nothing selected blocks Save', async () => {
    stub({ owed: () => [OCT] });
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(within(rows()[0]!).getByRole('checkbox'));
    expect(live()).toBe('Select at least one entry');
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('a tax invoice\'s Owed is not offered', async () => {
    stub({ taxed: () => [TAXED] });
    open();
    await screen.findAllByTestId('settle-client-row');
    expect(screen.queryByTestId('settle-client-tax-row')).toBeNull();
  });

  it('sends issue when the profile issues and the control is on; the toast lists the per-entry result', async () => {
    issuing.value = { canIssue: true, defaultPreference: 'ON_PAYMENT' };
    const { posts } = stub({
      owed: () => [OCT],
      apply: (r) => applied(r, [{ receivableId: A, status: 'issued', reason: null, document: { docType: 'TAX_INVOICE_RECEIPT', number: 7 } }]),
    });
    const { user, onSaved } = open();
    await screen.findAllByTestId('settle-client-row');
    expect(screen.getByTestId('settle-issue')).toBeChecked();
    await user.click(screen.getByRole('button', { name: /Apply/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(posts()[0]!.body).toMatchObject({ offerAfterSaving: true });
    expect(posts()[0]!.body).not.toHaveProperty('issue');
    expect(await screen.findByText(/October fees · /)).toBeInTheDocument();
  });

  it('MUT-1957: a dollar payment gets the document control too (no shekel gate: the pack decides)', async () => {
    issuing.value = { canIssue: true, defaultPreference: 'ON_PAYMENT' };
    stub({ owed: () => [OCT] });
    open({ currency: 'USD' as Currency, currencies: ['USD'] as Currency[], applyPaymentId: undefined });
    await screen.findAllByTestId('settle-client-row');
    expect(screen.getByTestId('settle-issue')).toBeChecked();
  });

  it('MUT-1957: the drawer becomes the result card when the server answers a next step, and closes from its Close', async () => {
    issuing.value = { canIssue: true, defaultPreference: 'PAYMENT_REQUEST_FIRST' };
    const next = { state: 'WAITS', document: null, offers: [], place: 'TO_ISSUE', why: 'LATER', reason: null, canSkip: null };
    stub({ owed: () => [OCT], apply: () => json({ payment: { id: MONEY }, receivables: [OCT], issues: [], next }, 201) });
    const { user, onSaved } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(screen.getByRole('button', { name: /Apply/ }));
    expect(await screen.findByRole('link', { name: 'Waits in To issue' })).toBeInTheDocument();
    expect(screen.queryByTestId('settle-client-form')).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('next-step-done'));
    expect(onSaved).toHaveBeenCalledOnce();
    expect(trackPortal).toHaveBeenCalledWith('money_next_step_shown', expect.objectContaining({ path: 'apply', state: 'waits', place: 'to_issue', why: 'later', preference: 'payment_request_first' }));
  });

  it('money a document already stands on shows no document control and sends no issue', async () => {
    issuing.value = { canIssue: true, defaultPreference: 'ON_PAYMENT' };
    const { posts } = stub({ owed: () => [OCT], received: () => [money(MONEY, '5000.00', '2026-11-28', { hasDocument: true })] });
    const { user, onSaved } = open();
    await screen.findAllByTestId('settle-client-row');
    expect(screen.queryByTestId('settle-issue')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Apply/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(posts()[0]!.body).not.toHaveProperty('issue');
  });

  it('409 re-reads and says the entries changed', async () => {
    let owed = [OCT, NOV];
    stub({ owed: () => owed, apply: () => fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH' }) });
    const { user, onSaved } = open();
    await screen.findAllByTestId('settle-client-row');
    owed = [NOV];
    await user.click(screen.getByRole('button', { name: /Apply/ }));
    expect(await screen.findByTestId('settle-client-notice')).toHaveTextContent(/paid elsewhere|Entries changed/);
    expect(onSaved).not.toHaveBeenCalled();
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('HAS_DOCUMENT takes that entry off the list and says it changed; the rest stays', async () => {
    stub({ owed: () => [OCT, NOV], apply: () => fail(409, 'CONFLICT', { reason: 'HAS_DOCUMENT', receivableId: A }) });
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(screen.getByRole('button', { name: /Apply/ }));
    expect(await screen.findByTestId('settle-client-notice')).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('a network failure keeps everything and retries with the same key', async () => {
    let n = 0;
    const { posts } = stub({
      owed: () => [OCT],
      apply: (r) => (n++ === 0 ? fail(503, 'INTERNAL') : applied(r)),
    });
    const { user, onSaved } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(screen.getByRole('button', { name: /Apply/ }));
    expect(await screen.findByTestId('settle-client-notice')).toHaveTextContent("Couldn't save");
    await user.click(screen.getByRole('button', { name: /Apply/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const keys = posts().map((p) => p.headers.get('Idempotency-Key'));
    expect(keys[0]).toBe(keys[1]);
  });
});

describe('SettleClientDrawer, the source switch (MUT-412)', () => {
  it('lists New transfer and each received money in this currency, oldest first; other currencies are not offered', async () => {
    stub({ received: () => [money(MONEY_2, '700.00', '2026-11-30'), money(MONEY, '500.00', '2026-11-28'), money(USD, '90.00', '2026-11-20', { currency: 'USD' })] });
    open({ applyPaymentId: undefined });
    await screen.findAllByTestId('settle-client-row');
    await screen.findByRole('radio', { name: 'New transfer' });
    const labels = within(screen.getByRole('radiogroup', { name: 'Source' }))
      .getAllByRole('radio')
      .map((b) => strip(b.textContent));
    expect(labels).toEqual(['New transfer', '₪500.00 · Received Nov 28, 2026', '₪700.00 · Received Nov 30, 2026']);
  });

  it('picking money reports its id; New transfer reports null', async () => {
    stub();
    const { user, onSourceChange } = open({ applyPaymentId: undefined });
    await screen.findAllByTestId('settle-client-row');
    await user.click(await screen.findByRole('radio', { name: named(/Received Nov 28, 2026/) }));
    expect(onSourceChange).toHaveBeenCalledWith(MONEY);
  });

  it('no money, no switch', async () => {
    stub({ received: () => [] });
    open({ applyPaymentId: undefined });
    await screen.findAllByTestId('settle-client-row');
    expect(screen.queryByText('New transfer')).toBeNull();
  });

  it('a source that is no longer open falls back to a new transfer', async () => {
    stub({ received: () => [] });
    open();
    await screen.findAllByTestId('settle-client-row');
    expect(strip(screen.getByRole('heading', { level: 2 }).textContent)).toMatch(/Record payment/);
  });
});
