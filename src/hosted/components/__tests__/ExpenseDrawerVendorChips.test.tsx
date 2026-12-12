import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../Toast';
import { ExpenseDrawer } from '../ExpenseDrawer';

/** MUT-1031 (epic MUT-1027, ADR-525): vendor chips in the Record expense drawer. */
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));
vi.mock('../SaveMoment/useHeldCreate', () => ({
  useHeldCreate: () => async (request: { send: (options: { keepalive: boolean }) => Promise<unknown> }) => ({ outcome: 'saved', value: await request.send({ keepalive: false }) }),
}));

const fetchMock = vi.fn();
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const category = (id: string, name: string) => ({ id, name, color: null, archived: false, version: 1, createdAt: '', updatedAt: '' });
const DIRECTORY = { items: [], nextCursor: null };
const vendor = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, matchedName: name, exact: false, registrationNo: null, phone: null, email: null,
  lastCategoryId: null, lastCurrency: null, lastVat: null, suggestedCategoryId: null, usualAmount: null, ...over,
});
const AROMA = vendor('v1', 'Aroma', { suggestedCategoryId: 'cat-food', lastCurrency: 'ILS', usualAmount: { amount: '18.00', amountMinor: '1800', currency: 'ILS' } });
const PANGO = vendor('v2', 'Pango');
const BEZEQ = vendor('v3', 'Bezeq', { usualAmount: { amount: '119.90', amountMinor: '11990', currency: 'ILS' } });
const SAVED = { id: 'e1', occurredOn: '2026-12-12', amount: '18.00', currency: 'ILS', title: null, vendor: 'Aroma', vendorId: 'v1', categoryId: 'cat-food', customerId: null, projectId: null, notes: null, createdByUserId: 'u', captureSource: null, version: 1, createdAt: '', updatedAt: '', receipts: [], vat: null };

let vendorCalls: URL[] = [];
let sent: Record<string, unknown> | undefined;
let vendorAnswer: () => Promise<Response> | Response;

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
  vendorCalls = [];
  sent = undefined;
  vendorAnswer = () => ok({ items: [AROMA, PANGO, BEZEQ], ranking: 'context' });
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://portal.test');
    const method = (init.method ?? 'GET').toUpperCase();
    if (method === 'POST' && url.pathname === '/v1/expenses') {
      sent = JSON.parse(String(init.body));
      return ok(SAVED, 201);
    }
    if (url.pathname === '/v1/vendors') {
      vendorCalls.push(url);
      return vendorAnswer();
    }
    if (url.pathname === '/v1/expense-categories') return ok({ items: [category('cat-food', 'Food'), category('cat-2', 'Travel')] });
    return ok(DIRECTORY);
  });
});
afterEach(() => vi.unstubAllGlobals());

function renderDrawer() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <ExpenseDrawer profileId="org-1" mode="create" onClose={onClose} defaultCurrency="USD" startTyping />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onClose };
}
const chip = (name: RegExp) => screen.findByRole('button', { name });
const amount = () => screen.getByPlaceholderText('0.00') as HTMLInputElement;
const currency = () => screen.getByLabelText(/^Currency/) as HTMLSelectElement;
const vendorInput = () => screen.getByLabelText('Vendor') as HTMLInputElement;
const categorySelect = () => screen.getByLabelText(/^Category/) as HTMLSelectElement;

describe('ExpenseDrawer vendor chips (MUT-1031)', () => {
  it('asks for the date with three vendors and shows the chips in rank order, usual amounts included', async () => {
    renderDrawer();
    const first = await chip(/^Aroma/);
    expect(first).toHaveAccessibleName(/Aroma, .*18\.00/);
    expect(screen.getAllByRole('group', { name: 'Vendor suggestions' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^(Aroma|Pango|Bezeq)/ }).map((b) => b.textContent?.slice(0, 5))).toEqual(['Aroma', 'Pango', 'Bezeq']);
    const chipsCall = vendorCalls.find((u) => u.searchParams.get('limit') === '3');
    expect(chipsCall?.searchParams.get('on')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('suggestion_shown', { place: 'expense_drawer', count: 3, mode: 'ranked' }));
  });

  it('one click fills the vendor, category, currency and amount; the chip lights; the save says suggestion', async () => {
    const user = userEvent.setup();
    const { onClose } = renderDrawer();
    await user.click(await chip(/^Aroma/));
    expect(vendorInput().value).toBe('Aroma');
    expect(categorySelect().value).toBe('cat-food');
    expect(currency().value).toBe('ILS');
    expect(amount().value).toBe('18.00');
    expect(screen.getByRole('button', { name: /^Aroma/ })).toHaveAttribute('aria-pressed', 'true');
    expect(trackPortal).toHaveBeenCalledWith('suggestion_accepted', { place: 'expense_drawer', rank: 1, field: 'vendor' });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent).toMatchObject({ vendor: 'Aroma', amount: '18.00', currency: 'ILS', categoryId: 'cat-food' });
    expect(trackPortal).toHaveBeenCalledWith('expense_recorded', { currency: 'ILS', payee_source: 'suggestion' });
  });

  it('fills only what is empty: a typed amount and a chosen category stay', async () => {
    const user = userEvent.setup();
    renderDrawer();
    await chip(/^Aroma/);
    await user.type(amount(), '40');
    await user.selectOptions(categorySelect(), 'cat-2');
    await user.click(await chip(/^Aroma/));
    expect(amount().value).toBe('40');
    expect(categorySelect().value).toBe('cat-2');
    expect(currency().value).toBe('USD');
    expect(vendorInput().value).toBe('Aroma');
  });

  it('clicking the lit chip again puts back exactly what the click filled', async () => {
    const user = userEvent.setup();
    renderDrawer();
    await user.click(await chip(/^Aroma/));
    await user.click(screen.getByRole('button', { name: /^Aroma/ }));
    expect(vendorInput().value).toBe('');
    expect(amount().value).toBe('');
    expect(categorySelect().value).toBe('');
    expect(currency().value).toBe('USD');
    expect(screen.getByRole('button', { name: /^Aroma/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('typing a vendor hides the chips; a typed vendor saves as typed', async () => {
    const user = userEvent.setup();
    const { onClose } = renderDrawer();
    await chip(/^Aroma/);
    await user.type(vendorInput(), 'Kiosk');
    expect(screen.queryByRole('group', { name: 'Vendor suggestions' })).not.toBeInTheDocument();
    await user.type(amount(), '5');
    await user.selectOptions(categorySelect(), 'cat-2');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(trackPortal).toHaveBeenCalledWith('expense_recorded', { currency: 'USD', payee_source: 'typed' });
  });

  it('shows no chips when the ranking takes longer than 800 ms, and none later', async () => {
    vendorAnswer = () => new Promise((resolve) => setTimeout(() => resolve(ok({ items: [AROMA], ranking: 'context' })), 1000));
    renderDrawer();
    await screen.findByLabelText('Vendor');
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(screen.queryByRole('group', { name: 'Vendor suggestions' })).not.toBeInTheDocument();
    expect(trackPortal).not.toHaveBeenCalledWith('suggestion_shown', expect.anything());
  });

  it('shows no chips when the request fails', async () => {
    vendorAnswer = () => ok({ error: { code: 'X', message: 'x', details: null, requestId: 'r' } }, 500);
    renderDrawer();
    await screen.findByLabelText('Vendor');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByRole('group', { name: 'Vendor suggestions' })).not.toBeInTheDocument();
  });

  it('offers the vendor category as one chip under Category when a known vendor is typed without one', async () => {
    const user = userEvent.setup();
    renderDrawer();
    await chip(/^Aroma/);
    await user.type(vendorInput(), 'Aroma');
    await user.click(await screen.findByRole('button', { name: 'Food' }));
    expect(categorySelect().value).toBe('cat-food');
    expect(trackPortal).toHaveBeenCalledWith('suggestion_accepted', { place: 'expense_drawer', rank: 1, field: 'category' });
  });
});
