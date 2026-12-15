import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Currency, Receivable } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { profile, type StubRequest } from '../../__tests__/harness';
import { CUSTOMERS, PROJECTS, receivable } from '../../pages/__tests__/fixtures';
import { useSavedFlashStore } from '../../../lib/savedFlashStore';
import { ToastProvider } from '../Toast';
import { SettleClientDrawer, type SettleClientDrawerProps } from '../SettleClientDrawer';
import { unnamedControls } from '../../__tests__/a11yNames';

/** MUT-1025: Record payment for several entries (MUT-85 portal, design A). */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));
const issuing = vi.hoisted(() => ({ value: { canIssue: false, defaultPreference: 'ON_PAYMENT' as string } }));
vi.mock('../../data/issuedQueries', () => ({ useIssueWithPayment: () => issuing.value, useIssueAfterSave: () => ({ offer: true, exempt: false, defaultPreference: 'ON_PAYMENT' }) }));

const C1 = CUSTOMERS[0].id;
const P1 = PROJECTS[0].id;
const A = 'a1111111-1111-4111-8111-111111111111';
const B = 'a2222222-2222-4222-8222-222222222222';
const C = 'a3333333-3333-4333-8333-333333333333';
const F = 'a4444444-4444-4444-8444-444444444444';
const N = 'a5555555-5555-4555-8555-555555555555';
const T = 'a6666666-6666-4666-8666-666666666666';
const PAYMENT = 'c1111111-1111-4111-8111-111111111111';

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
// Three open entries, ₪3,000 + ₪2,000 + ₪3,000 = ₪8,000 (the QA scenario's ₪7,400 pays two and part of the third).
const OCT = entry(A, 'October fees', '3000.00', '2026-09-30');
const NOV = entry(B, 'Annual reports', '2000.00', '2026-10-31');
const DEC = entry(C, 'November fees', '3000.00', '2026-11-30');
const LATER = entry(F, 'Retainer 2030', '1000.00', '2030-01-31');

const strip = (text: string | null | undefined) => (text ?? '').replace(/[⁦-⁩]/g, '');
/** Amounts carry bidi isolates; match names without them. */
const named = (pattern: RegExp) => (name: string) => pattern.test(strip(name));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, details?: unknown) => json({ error: { code, message: code, details: details ?? null, requestId: 'req-1' } }, status);

interface Routes {
  owed?: () => Receivable[];
  taxed?: () => Receivable[];
  /** Serve the list in pages of this size, the cursor being the next offset (MUT-1032). */
  pageSize?: number;
  settle?: (request: StubRequest) => Response | Promise<Response>;
  pref?: string | null;
}

const settled = (request: StubRequest, issues: unknown[] = []) => {
  const allocations = (request.body as { allocations: Array<{ receivableId: string }> }).allocations;
  return json({ payment: { id: PAYMENT }, receivables: allocations.map((a) => [OCT, NOV, DEC, LATER].find((r) => r.id === a.receivableId)), issues }, 201);
};

function stub({ owed = () => [DEC, OCT, NOV], taxed = () => [], pageSize = Infinity, settle = (r) => settled(r), pref = null }: Routes = {}) {
  const calls: StubRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      const request = { method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      calls.push(request);
      if (url.pathname === '/v1/customers') return json({ items: CUSTOMERS.map((c, i) => (i === 0 ? { ...c, documentsPreference: pref } : c)), nextCursor: null });
      if (url.pathname === '/v1/projects') return json({ items: PROJECTS, nextCursor: null });
      if (method === 'GET' && url.pathname === '/v1/receivables') {
        const all = url.searchParams.get('origin') === 'ISSUED_DOCUMENT' ? taxed() : owed();
        const from = Number(url.searchParams.get('cursor') ?? 0);
        const to = from + pageSize;
        return json({ items: all.slice(from, to), nextCursor: to < all.length ? String(to) : null });
      }
      if (method === 'POST' && url.pathname === '/v1/receivables/settle') return settle(request);
      return fail(404, 'NOT_FOUND');
    }),
  );
  return { calls, posts: () => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/receivables/settle') };
}

function open(props: Partial<SettleClientDrawerProps> = {}) {
  const handlers = { onClose: vi.fn(), onSaved: vi.fn(), onRecordExtra: vi.fn(), onIssueReceipt: vi.fn(), onCurrencyChange: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <ToastProvider>
          <SettleClientDrawer profile={BUSINESS} customerId={C1} currency={'ILS' as Currency} currencies={['ILS']} {...handlers} {...props} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), ...handlers };
}

const amountField = () => document.getElementById('hosted-settle-client-amount') as HTMLInputElement;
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

describe('SettleClientDrawer (MUT-1025)', () => {
  it('MUT-895: names every field, each entry checkbox by its row', async () => {
    stub();
    open();
    await screen.findAllByTestId('settle-client-row');
    expect(unnamedControls()).toEqual([]);
  });

  it('lists due entries oldest first, all selected, the amount prefilled with their total and the title with what is left', async () => {
    stub();
    open();
    await screen.findAllByTestId('settle-client-row');
    expect(rows().map((r) => within(r).getByRole('checkbox').getAttribute('id'))).toEqual([A, B, C].map((id) => `hosted-settle-row-${id}`));
    expect(rows().every((r) => (within(r).getByRole('checkbox') as HTMLInputElement).checked)).toBe(true);
    expect(amountField()).toHaveValue('8000.00');
    expect(strip(screen.getByRole('heading', { level: 2 }).textContent)).toMatch(/Record payment · ₪8,000\.00 left/);
    expect(live()).toBe('Covers 3 entries');
  });

  it('untyped amount follows the selection; unselected rows say Skipped', async () => {
    stub();
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(within(rows()[1]!).getByRole('checkbox'));
    expect(amountField()).toHaveValue('6000.00');
    expect(outcomes()).toEqual(['Received in full', 'Skipped', 'Received in full']);
  });

  it('a typed amount stays and fills selected rows oldest first, the last partly', async () => {
    stub();
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.clear(amountField());
    await user.type(amountField(), '7400');
    expect(outcomes()).toEqual(['Received in full', 'Received in full', '₪2,400.00 now · ₪600.00 still owed']);
    // Unselecting keeps the typed figure and re-runs the split.
    await user.click(within(rows()[0]!).getByRole('checkbox'));
    expect(amountField()).toHaveValue('7400');
    expect(live()).toMatch(/₪2,400\.00 more than the selected entries owe/);
  });

  it('a small amount leaves later rows Not reached', async () => {
    stub();
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.clear(amountField());
    await user.type(amountField(), '1000');
    expect(outcomes()).toEqual(['₪1,000.00 now · ₪2,000.00 still owed', 'Not reached', 'Not reached']);
    expect(live()).toBe('Covers 1 entry');
  });

  it('excess blocks Save and offers Select more entries while unselected rows exist', async () => {
    stub();
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(within(rows()[2]!).getByRole('checkbox'));
    await user.clear(amountField());
    await user.type(amountField(), '6000');
    expect(live()).toMatch(/₪1,000\.00 more than the selected entries owe/);
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Select more entries' }));
    expect(within(rows()[2]!).getByRole('checkbox')).toHaveFocus();
  });

  it('excess with every row selected offers recording the extra as received', async () => {
    stub();
    const { user, onRecordExtra } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.clear(amountField());
    await user.type(amountField(), '8600');
    await user.click(screen.getByRole('button', { name: named(/Record the extra ₪600\.00 as received/) }));
    expect(onRecordExtra).toHaveBeenCalledOnce();
  });

  it('nothing selected says so and blocks Save', async () => {
    stub({ owed: () => [OCT] });
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(within(rows()[0]!).getByRole('checkbox'));
    expect(live()).toBe('Select at least one entry');
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
  });

  it('lists a future entry last, unselected; selected and partly reached it says what is owed from today', async () => {
    stub({ owed: () => [LATER, OCT] });
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    expect(screen.getByText('Not owed yet')).toBeInTheDocument();
    expect(within(rows()[1]!).getByRole('checkbox')).not.toBeChecked();
    expect(strip(screen.getByRole('heading', { level: 2 }).textContent)).toMatch(/₪3,000\.00 left/);
    await user.click(within(rows()[1]!).getByRole('checkbox'));
    await user.clear(amountField());
    await user.type(amountField(), '3400');
    expect(outcomes()[1]).toBe('₪600.00 owed from today');
  });

  it('lists tax-invoice Owed apart, with Issue receipt and no checkbox', async () => {
    stub({ taxed: () => [entry(T, 'Invoice 2051', '1170.00', '2026-10-15', { origin: 'ISSUED_DOCUMENT' })] });
    const { user, onIssueReceipt } = open();
    const tax = await screen.findByTestId('settle-client-tax-row');
    expect(within(tax).queryByRole('checkbox')).toBeNull();
    expect(strip(screen.getByRole('heading', { level: 2 }).textContent)).toMatch(/₪9,170\.00 left/);
    await user.click(within(tax).getByRole('button', { name: 'Issue receipt' }));
    expect(onIssueReceipt).toHaveBeenCalledWith(T);
  });

  it('says Nothing owed with only Close when the client owes nothing in this currency', async () => {
    stub({ owed: () => [] });
    open();
    expect(await screen.findByText('Nothing owed by this client')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
  });

  it('MUT-1032: reads every page, so a client with 250 open entries can pick any of them, oldest first by due date', async () => {
    // 250 due entries, newest first as the server might return them; the oldest sits on the last page.
    const many = Array.from({ length: 250 }, (_, i) => {
      const n = 249 - i;
      const id = `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
      const day = new Date(Date.UTC(2025, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);
      return entry(id, `Entry ${n}`, '10.00', day);
    });
    const { calls } = stub({ owed: () => many, pageSize: 200 });
    open();
    await waitFor(() => expect(rows()).toHaveLength(250));
    expect(within(rows()[0]!).getByRole('checkbox').getAttribute('id')).toBe('hosted-settle-row-b0000000-0000-4000-8000-000000000000');
    expect(within(rows()[249]!).getByRole('checkbox').getAttribute('id')).toBe('hosted-settle-row-b0000000-0000-4000-8000-000000000249');
    expect(screen.queryByText(/Showing the oldest/)).not.toBeInTheDocument();
    const owedReads = calls.filter((c) => c.url.pathname === '/v1/receivables' && c.url.searchParams.get('origin') === 'ADJUSTMENT');
    expect(owedReads.map((c) => c.url.searchParams.get('cursor'))).toEqual([null, '200']);
  });

  it('saves one request with the split, Bank by default, then toasts per entry, flashes the ledger line and tracks entries only', async () => {
    issuing.value = { canIssue: true, defaultPreference: 'ON_PAYMENT' };
    const { posts } = stub({
      settle: (r) =>
        settled(r, [
          { receivableId: A, status: 'issued', reason: null, document: { docType: 'TAX_INVOICE_RECEIPT', number: 2051 } },
          { receivableId: B, status: 'not_due', reason: null, document: null },
          { receivableId: C, status: 'held', reason: 'ALLOCATION_HELD', document: null },
        ]),
    });
    const { user, onSaved } = open();
    await screen.findAllByTestId('settle-client-row');
    expect(screen.getByTestId('settle-issue')).toBeChecked();
    expect(screen.getByText('Issue documents')).toBeInTheDocument();
    await user.clear(amountField());
    await user.type(amountField(), '7400');
    await user.click(screen.getByRole('button', { name: named(/Record ₪7,400\.00/) }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.body).toMatchObject({
      customerId: C1,
      currency: 'ILS',
      method: 'BANK',
      offerAfterSaving: true,
      allocations: [
        { receivableId: A, amount: '3000.00' },
        { receivableId: B, amount: '2000.00' },
        { receivableId: C, amount: '2400.00' },
      ],
    });
    expect(posts()[0]!.headers.get('Idempotency-Key')).toBeTruthy();
    const toast = strip(screen.getByTestId('toast-live').textContent);
    expect(toast).toMatch(/Payment recorded · ₪7,400\.00 · 3 entries/);
    expect(toast).toMatch(/October fees · Tax invoice\/receipt 2051|October fees · .*2051/);
    expect(toast).toMatch(/Annual reports · Without document/);
    expect(toast).toMatch(/November fees · Waits in To issue/);
    expect(screen.queryByRole('button', { name: /Undo/ })).toBeNull();
    expect(useSavedFlashStore.getState().pending).toMatchObject({ kind: 'owed', ids: [PAYMENT] });
    expect(trackPortal).toHaveBeenCalledExactlyOnceWith('payment_recorded', { currency: 'ILS', entries: 3, surface: 'portal' });
  });

  it('has no document control for a No document client', async () => {
    issuing.value = { canIssue: true, defaultPreference: 'ON_PAYMENT' };
    stub({ pref: 'NO_DOCUMENT' });
    open();
    await screen.findAllByTestId('settle-client-row');
    await waitFor(() => expect(screen.queryByTestId('settle-issue')).toBeNull());
  });

  it('a network failure keeps everything and retries with the same key', async () => {
    let attempt = 0;
    const { posts } = stub({ settle: (r) => (++attempt === 1 ? fail(503, 'INTERNAL') : settled(r)) });
    const { user, onSaved } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.clear(amountField());
    await user.type(amountField(), '7400');
    await user.click(screen.getByRole('button', { name: named(/Record ₪7,400\.00/) }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeInTheDocument();
    expect(amountField()).toHaveValue('7400');
    await user.click(screen.getByRole('button', { name: named(/Record ₪7,400\.00/) }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.headers.get('Idempotency-Key')).toBe(posts()[0]!.headers.get('Idempotency-Key'));
  });

  it('a 409 re-reads: keeps the typed amount and open selections, marks new rows New, drops the paid one, says so', async () => {
    let reads = 0;
    stub({
      owed: () => (++reads === 1 ? [OCT, NOV, DEC] : [OCT, DEC, entry(N, 'New work', '500.00', '2026-11-15')]),
      settle: () => fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH' }),
    });
    const { user } = open();
    await screen.findAllByTestId('settle-client-row');
    await user.click(within(rows()[2]!).getByRole('checkbox'));
    await user.clear(amountField());
    await user.type(amountField(), '4000');
    await user.click(screen.getByRole('button', { name: named(/Record ₪4,000\.00/) }));
    expect(strip((await screen.findByTestId('settle-client-notice')).textContent)).toBe('1 entry was paid elsewhere. Check and save again.');
    expect(amountField()).toHaveValue('4000');
    const ids = rows().map((r) => within(r).getByRole('checkbox').id);
    expect(ids).toEqual([A, N, C].map((id) => `hosted-settle-row-${id}`));
    const checked = rows().map((r) => (within(r).getByRole('checkbox') as HTMLInputElement).checked);
    expect(checked).toEqual([true, false, false]);
    expect(within(rows()[1]!).getByText('New')).toBeInTheDocument();
  });

  it('switching currency asks the host, and only shows the segment for several currencies', async () => {
    stub();
    const { user, onCurrencyChange } = open({ currencies: ['ILS', 'USD'] });
    await screen.findAllByTestId('settle-client-row');
    await user.click(screen.getByRole('radio', { name: 'USD' }));
    expect(onCurrencyChange).toHaveBeenCalledWith('USD');
  });

  it('joins each row outcome to its checkbox and has one live region; Arabic is right to left', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    stub();
    open();
    await screen.findAllByTestId('settle-client-row');
    const box = within(rows()[0]!).getByRole('checkbox');
    expect(box.getAttribute('aria-describedby')).toContain(`hosted-settle-row-${A}-outcome`);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(amountField()).toHaveAttribute('dir', 'ltr');
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByText('القيود التي تغطيها الدفعة')).toBeInTheDocument();
  });
});
