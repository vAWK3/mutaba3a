import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Receivable } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { me, profile, type StubRequest } from '../../__tests__/harness';
import { CUSTOMERS, PROJECTS, receivable } from '../../pages/__tests__/fixtures';
import { MeProvider } from '../../session/me';
import { ToastProvider } from '../Toast';
import { RecordPaymentDrawer } from '../RecordPaymentDrawer';

/** MUT-1830: Owed › Record payment offers one receipt for the n cheques it just saved, as Record income does (MUT-1825). */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));
vi.mock('../../data/issuedQueries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/issuedQueries')>()),
  useIssueWithPayment: () => ({ canIssue: true, defaultPreference: 'ON_PAYMENT' }),
}));

const R = 'b1111111-1111-4111-8111-111111111111';
const C1 = CUSTOMERS[0].id;
const P1 = PROJECTS[0].id;
const BUSINESS = profile({
  writerOfRecord: null,
  isPersonalDefault: false,
  owned: true,
  type: 'BUSINESS',
  access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' },
  income: { received: true, owed: true, customer: 'optional' },
  timezone: 'Asia/Jerusalem',
});
const owed = (): Receivable => ({ ...receivable(R, C1, P1, '5000.00', 'DUE', '2026-10-15'), origin: 'ADJUSTMENT' });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stub(bundleNext?: unknown) {
  const posts: StubRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      const request = { method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      if (url.pathname === '/v1/customers') return json({ items: CUSTOMERS, nextCursor: null });
      if (url.pathname === '/v1/projects') return json({ items: PROJECTS, nextCursor: null });
      if (method === 'GET' && url.pathname === `/v1/receivables/${R}`) return json(owed());
      if (method === 'GET' && url.pathname === '/v1/cheques') return json({ items: [], nextCursor: null });
      if (method === 'POST') {
        posts.push(request);
        return url.pathname.endsWith('/settle') ? json({ receivable: owed(), payment: {} }, 201) : json({ bundleId: 'b9', payments: [], cheques: [], ...(bundleNext ? { next: bundleNext } : {}) }, 201);
      }
      return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
    }),
  );
  return posts;
}

function renderDrawer() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onClose = vi.fn();
  const onSettled = vi.fn();
  const onOfferIssue = vi.fn();
  const person = me([BUSINESS]);
  person.user.features.push('cheques');
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <MeProvider me={person}>
          <ToastProvider>
            <RecordPaymentDrawer profile={BUSINESS} receivableId={R} onClose={onClose} onSettled={onSettled} onOfferIssue={onOfferIssue} />
          </ToastProvider>
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onClose, onSettled, onOfferIssue, user: userEvent.setup() };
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

async function openCheque(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByLabelText('Amount (ILS)');
  await user.click(within(screen.getByRole('radiogroup', { name: 'Method' })).getByRole('radio', { name: 'Cheque' }));
  await user.click(screen.getByTestId('cheque-type-it'));
}

async function fill(user: ReturnType<typeof userEvent.setup>, index: number, f: { number: string; amount: string; due: string }) {
  const line = screen.getByTestId(`cheque-line-${index}`);
  for (const [label, value] of [[/Cheque no\./, f.number], [/^Bank/, '12'], [/^Branch/, '600'], [/^Account/, '123456'], [/^Amount/, f.amount]] as const) {
    const input = within(line).getByLabelText(label);
    await user.clear(input);
    await user.type(input, value);
  }
  fireEvent.change(within(line).getByLabelText(/^Due date/), { target: { value: f.due } });
}

describe('one receipt for n cheques on an Owed (MUT-1830)', () => {
  it('the saved toast offers Issue one receipt · 2 cheques, which starts a receipt for the bundle at the cheques’ sum', async () => {
    stub();
    const { user, onClose, onOfferIssue } = renderDrawer();
    await openCheque(user);
    await fill(user, 0, { number: '77', amount: '1000', due: '2026-11-20' });
    await user.click(screen.getByTestId('cheque-next'));
    await fill(user, 1, { number: '78', amount: '500.50', due: '2026-12-20' });
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    await user.click(await screen.findByRole('button', { name: 'Issue one receipt · 2 cheques' }));
    expect(onOfferIssue).toHaveBeenCalledTimes(1);
    expect(onOfferIssue).toHaveBeenCalledWith(
      expect.objectContaining({ docType: 'RECEIPT', customerId: C1, fromEntry: { kind: 'bundle', bundleId: 'b9' }, lines: [expect.objectContaining({ unitPrice: '1500.50', pricesIncludeVat: true })] }),
    );
  });
  it('MUT-1957: when the server answers a next step the drawer becomes the result card; Issue opens the bundle receipt the server offered', async () => {
    const next = { state: 'OFFER', document: null, offers: [{ docType: 'RECEIPT', appliesToDocumentId: null, skipCustomer: false }], place: null, why: null, reason: null, canSkip: null };
    stub(next);
    const { user, onClose, onOfferIssue } = renderDrawer();
    await openCheque(user);
    await fill(user, 0, { number: '77', amount: '1000', due: '2026-11-20' });
    await user.click(screen.getByTestId('cheque-next'));
    await fill(user, 1, { number: '78', amount: '500.50', due: '2026-12-20' });
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    const issue = await screen.findByRole('button', { name: 'Issue a receipt' });
    expect(screen.getByText(/2 cheques/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(issue);
    expect(onOfferIssue).toHaveBeenCalledWith(expect.objectContaining({ docType: 'RECEIPT', fromEntry: { kind: 'bundle', bundleId: 'b9' }, lines: [expect.objectContaining({ unitPrice: '1500.50' })] }));
    expect(onClose).toHaveBeenCalled();
  });
});
