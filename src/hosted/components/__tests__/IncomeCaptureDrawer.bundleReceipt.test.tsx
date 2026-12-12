import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { me, profile, type StubRequest } from '../../__tests__/harness';
import { MeProvider } from '../../session/me';
import { ToastProvider } from '../Toast';
import { IncomeCaptureDrawer } from '../IncomeCaptureDrawer';

/** MUT-1825 (item 1, MUT-1481): n cheques saved as a bundle offer one receipt for all of them. */

vi.mock('../SaveMoment/useHeldCreate', () => ({
  useHeldCreate: () => async (request: { send: (options: { keepalive: boolean }) => Promise<unknown> }) => ({ outcome: 'saved', value: await request.send({ keepalive: false }) }),
}));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../data/issuedQueries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/issuedQueries')>()),
  useIssueAfterSave: () => ({ offer: true, exempt: false, defaultPreference: 'TAX_INVOICE_FIRST' }),
}));

const C1 = 'c1111111-1111-4111-8111-111111111111';
const BUSINESS = profile({
  writerOfRecord: null,
  isPersonalDefault: false,
  owned: true,
  type: 'BUSINESS',
  access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' },
  income: { received: true, owed: true, customer: 'optional' },
  timezone: 'Asia/Jerusalem',
  defaultCurrency: 'ILS',
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stub() {
  const posts: StubRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      const request = { method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      if (method === 'GET' && url.pathname === '/v1/customers') return json({ items: [{ id: C1, name: 'Nour Studio', status: 'ACTIVE' }], nextCursor: null });
      if (method === 'GET' && url.pathname === '/v1/cheques') return json({ items: [], nextCursor: null });
      if (method === 'POST' && url.pathname === '/v1/cheque-bundles') {
        posts.push(request);
        return json({ bundleId: 'b1', payments: [], cheques: [] }, 201);
      }
      return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
    }),
  );
  return posts;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-14T09:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('one receipt for n cheques (MUT-1825, MUT-1481)', () => {
  it('the saved toast offers Issue one receipt · 2 cheques, which starts a receipt for the bundle at the cheques’ sum', async () => {
    stub();
    const onOfferIssue = vi.fn();
    const person = me([BUSINESS]);
    person.user.features.push('cheques');
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <HostedLanguageProvider>
          <MeProvider me={person}>
            <ToastProvider>
              <IncomeCaptureDrawer profile={BUSINESS} initialKind="received" defaultCustomerId={C1} onClose={vi.fn()} onOfferIssue={onOfferIssue} />
            </ToastProvider>
          </MeProvider>
        </HostedLanguageProvider>
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole('button', { name: /More details/ }));
    await user.click(within(screen.getByRole('radiogroup', { name: 'Method' })).getByRole('radio', { name: 'Cheque' }));
    await user.click(screen.getByTestId('cheque-type-it'));
    const fill = async (index: number, fields: Record<string, string>) => {
      const line = screen.getByTestId(`cheque-line-${index}`);
      for (const [label, value] of Object.entries(fields)) {
        const input = within(line).getByLabelText(new RegExp(label));
        await user.clear(input);
        await user.type(input, value);
      }
    };
    await fill(0, { 'Cheque no\\.': '100', '^Bank$': '12', '^Branch': '600', '^Account': '123456', '^Amount': '500' });
    fireEvent.change(within(screen.getByTestId('cheque-line-0')).getByLabelText(/^Due date/), { target: { value: '2026-11-20' } });
    await user.click(screen.getByTestId('cheque-next'));
    await screen.findByTestId('cheque-line-1');
    await fill(1, { '^Amount': '250.50' });
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await user.click(await screen.findByRole('button', { name: 'Issue one receipt · 2 cheques' }));
    expect(onOfferIssue).toHaveBeenCalledWith(
      expect.objectContaining({ docType: 'RECEIPT', customerId: C1, fromEntry: { kind: 'bundle', bundleId: 'b1' }, lines: [expect.objectContaining({ unitPrice: '750.50', pricesIncludeVat: true })] }),
    );
    await waitFor(() => expect(onOfferIssue).toHaveBeenCalledTimes(1));
  });
});
