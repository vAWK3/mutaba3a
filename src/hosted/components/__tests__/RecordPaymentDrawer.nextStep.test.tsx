import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Receivable } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { profile } from '../../__tests__/harness';
import { CUSTOMERS, PROJECTS, receivable } from '../../pages/__tests__/fixtures';
import { ToastProvider } from '../Toast';
import { RecordPaymentDrawer } from '../RecordPaymentDrawer';

/** MUT-1957 (option B): Owed › Record payment ends in the result card the server's `next` describes, for any currency. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));
const issuing = vi.hoisted(() => ({ value: { canIssue: true, defaultPreference: 'ON_PAYMENT' as string }, offer: true }));
vi.mock('../../data/issuedQueries', () => ({
  useIssueWithPayment: () => issuing.value,
  useIssueAfterSave: () => ({ offer: issuing.offer, exempt: false, defaultPreference: 'ON_PAYMENT' }),
}));

const R = 'b1111111-1111-4111-8111-111111111111';
const PAY = 'e1111111-1111-4111-8111-111111111111';
const BUSINESS = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' }, timezone: 'Asia/Jerusalem' });
const owed = (overrides: Partial<Receivable> = {}): Receivable => ({ ...receivable(R, CUSTOMERS[0].id, PROJECTS[0].id, '2000.00', 'DUE', '2026-10-15'), origin: 'ADJUSTMENT', currency: 'USD', ...overrides });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const step = (over: Record<string, unknown>) => ({ state: 'NONE', document: null, offers: [], place: null, why: null, reason: null, canSkip: null, ...over });
const doc = { id: 'd1111111-1111-4111-8111-111111111111', docType: 'TAX_INVOICE_RECEIPT', number: 70045, documentDate: '2026-10-14' };

function stub(current: Receivable, answer: Record<string, unknown>, pref: string | null = null) {
  const calls: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      calls.push({ method, path: url.pathname, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      if (url.pathname === '/v1/customers') return json({ items: CUSTOMERS.map((c, i) => (i === 0 ? { ...c, documentsPreference: pref } : c)), nextCursor: null });
      if (url.pathname === '/v1/projects') return json({ items: PROJECTS, nextCursor: null });
      if (method === 'GET' && url.pathname === `/v1/receivables/${R}`) return json(current);
      if (method === 'POST' && url.pathname === '/v1/documents-due/issue') return json({ results: [{ entry: { kind: 'received', id: PAY }, status: 'issued', reason: null, document: doc, next: step({ state: 'ISSUED', document: doc }) }], issued: 1 });
      if (method === 'POST') return json({ receivable: { ...current, outstanding: '0.00', status: 'PAID' }, payment: { id: PAY }, ...answer }, 201);
      return json({ error: { code: 'NOT_FOUND', message: 'x', requestId: 'r' } }, 404);
    }),
  );
  return calls;
}

function open() {
  const onSettled = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <ToastProvider>
          <RecordPaymentDrawer profile={BUSINESS} receivableId={R} onClose={onClose} onSettled={onSettled} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), onSettled, onClose };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  issuing.value = { canIssue: true, defaultPreference: 'ON_PAYMENT' };
  issuing.offer = true;
  trackPortal.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('Record payment ends in the next step (MUT-1957)', () => {
  it('a dollar payment shows the document control: the shekel gate is gone', async () => {
    stub(owed(), { issue: { status: 'issued', reason: null, document: doc } });
    open();
    expect(await screen.findByTestId('settle-issue')).toBeChecked();
  });

  it('ISSUED: the card shows the document number; Close hands the result to the page', async () => {
    const calls = stub(owed(), { issue: { status: 'issued', reason: null, document: doc }, next: step({ state: 'ISSUED', document: doc }) });
    const { user, onSettled } = open();
    await screen.findByTestId('settle-issue');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByText('Document 70045 issued.')).toBeInTheDocument();
    expect(screen.getByText(/Payment recorded · .*2,000\.00/)).toBeInTheDocument();
    expect(screen.queryByTestId('settle-issue')).toBeNull();
    expect(onSettled).not.toHaveBeenCalled();
    // left on, the control sends no issue (the server's rule decides) and says what the person set for offers
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ offerAfterSaving: true });
    expect(calls.find((c) => c.method === 'POST')?.body).not.toHaveProperty('issue');
    await user.click(screen.getByTestId('next-step-done'));
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it('OFFER (transaction invoice first, no request): the card offers the document; Issue issues it for this payment and shows it', async () => {
    const calls = stub(owed(), { issue: { status: 'not_requested', reason: null, document: null }, next: step({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null, skipCustomer: false }] }) }, 'PAYMENT_REQUEST_FIRST');
    const { user } = open();
    await screen.findByTestId('settle-issue');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await user.click(await screen.findByRole('button', { name: 'Issue a tax invoice/receipt' }));
    expect(await screen.findByText('Document 70045 issued.')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/v1/documents-due/issue')?.body).toMatchObject({ customerId: CUSTOMERS[0].id, items: [{ kind: 'received', id: PAY }] });
    expect(trackPortal).toHaveBeenCalledWith('money_next_step_shown', expect.objectContaining({ path: 'settle', state: 'offer', currency: 'USD', preference: 'payment_request_first' }));
    expect(trackPortal).toHaveBeenCalledWith('money_next_step_acted', expect.objectContaining({ action: 'issue', path: 'settle', doc_type: 'tax_invoice_receipt' }));
  });

  it('a No document client: plain settle, and the card says where it is kept', async () => {
    const calls = stub(owed(), { next: step({ state: 'WAITS', place: 'WITHOUT_DOCUMENT', why: 'NO_DOCUMENT' }) }, 'NO_DOCUMENT');
    const { user } = open();
    await screen.findByLabelText(/Amount/);
    await waitFor(() => expect(screen.queryByTestId('settle-issue')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByRole('link', { name: 'Kept in Without document' })).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.path).toBe(`/v1/receivables/${R}/settle`);
  });

  it('no answer from the server (invoicing off): today’s toast and the page takes over', async () => {
    stub(owed({ currency: 'ILS' }), {});
    const { user, onSettled } = open();
    await screen.findByLabelText(/Amount/);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalledOnce());
    expect(screen.queryByTestId('next-step')).toBeNull();
  });

  it('the setting off sends offerAfterSaving false', async () => {
    issuing.offer = false;
    const calls = stub(owed(), { next: step({ state: 'WAITS', place: 'TO_ISSUE', why: 'OFFER_OFF' }) });
    const { user } = open();
    await screen.findByLabelText(/Amount/);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByRole('link', { name: 'Waits in To issue' })).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ offerAfterSaving: false });
  });
});
