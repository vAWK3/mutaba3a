import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ToastProvider } from '../../Toast';
import { NewBillDrawer } from '../NewBillDrawer';
import type { HostedProfile } from '../../../api/client';

/** MUT-809: the VAT row inside the bill form (split, Remove, a rate error). */

vi.mock('../../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));

const fetchMock = vi.fn();
const PROFILE = { id: 'org-1', name: 'Firm', role: null, timezone: 'Asia/Jerusalem', defaultCurrency: 'ILS' } as unknown as HostedProfile;

const ok = (body: unknown, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function route(routes: Record<string, () => Response>) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://portal.test');
    const handler = routes[`${(init.method ?? 'GET').toUpperCase()} ${url.pathname}`];
    return handler ? handler() : ok({ items: [], nextCursor: null });
  });
}

function wrap(node: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>{node}</ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

async function openRow() {
  route({});
  const user = userEvent.setup();
  wrap(<NewBillDrawer profile={PROFILE} onClose={vi.fn()} onCreated={vi.fn()} />);
  await user.type(await screen.findByLabelText(/^Supplier \*/), 'Acme');
  await user.type(screen.getByLabelText(/^Amount/), '117');
  await user.click(screen.getByRole('button', { name: /VAT/ }));
  await user.selectOptions(screen.getByLabelText('Treatment'), 'STANDARD_RATED');
  return user;
}

describe('the VAT row on the bill form', () => {
  it('previews the split and Remove clears it', async () => {
    const user = await openRow();
    await user.type(screen.getByLabelText('Rate'), '17');
    const split = screen.getByTestId('expense-vat-split');
    expect(split).toHaveTextContent('100.00');
    expect(split).toHaveTextContent('17.00');
    await user.click(screen.getByRole('button', { name: 'Remove VAT' }));
    expect(screen.queryByTestId('expense-vat-split')).toBeNull();
  });

  it('a missing rate says so and focuses the rate', async () => {
    const user = await openRow();
    await user.click(screen.getByRole('button', { name: 'Save bill' }));
    await waitFor(() => expect(screen.getByLabelText('Rate')).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByLabelText('Rate')).toHaveFocus();
  });
});
