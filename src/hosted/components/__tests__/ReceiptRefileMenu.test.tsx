import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { ToastProvider } from '../Toast';
import { ReceiptUploader, type ReceiptUploaderProps } from '../ReceiptUploader';
import type { ExpenseReceipt } from '../../api/client';

/** MUT-1328 (ADR-461): Move on a receipt in the expense drawer — another expense of the profile, or back to To review. */

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));

const fetchMock = vi.fn();
const calls: Array<{ method: string; path: string; body: unknown }> = [];

function ok(body: unknown, status = 200) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const receipt = { id: 'r1', expenseId: 'e1', filename: 'cafe.pdf', mimeType: 'application/pdf', sizeBytes: 1000, status: 'READY', scanStatus: 'CLEAN', uploadedByUserId: 'u1', createdAt: '', completedAt: '' } as unknown as ExpenseReceipt;
const expense = (id: string, title: string, occurredOn = '2026-11-20') => ({ id, title, vendor: null, amount: '12.50', currency: 'ILS', occurredOn });

let refileAnswer: () => Response;

beforeEach(() => {
  calls.length = 0;
  refileAnswer = () => ok({ ...receipt, expenseId: 'e2' });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    const path = new URL(String(input), 'http://portal.test').pathname;
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : null });
    if (method === 'GET' && path === '/v1/expenses') return ok({ items: [expense('e1', 'Current'), expense('e2', 'Bakery'), expense('e3', 'Taxi')], nextCursor: null });
    if (method === 'POST' && path === '/v1/receipts/r1/refile') return refileAnswer();
    return ok({ error: { code: 'NOT_FOUND', message: 'nf' } }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function renderUploader(extra: Partial<ReceiptUploaderProps> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <ReceiptUploader profileId="org-1" expenseId="e1" receipts={[receipt]} canRefile {...extra} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

const refileCalls = () => calls.filter((c) => c.path === '/v1/receipts/r1/refile');

describe('ReceiptRefileMenu (MUT-1328)', () => {
  it('lists the other expenses and moves the receipt onto the one picked', async () => {
    const user = userEvent.setup();
    renderUploader();
    await user.click(screen.getByRole('button', { name: /Move receipt: cafe\.pdf/ }));
    const bakery = await screen.findByRole('menuitem', { name: /Bakery/ });
    expect(screen.queryByRole('menuitem', { name: /Current/ })).toBeNull();
    await user.click(bakery);
    await waitFor(() => expect(refileCalls()).toEqual([{ method: 'POST', path: '/v1/receipts/r1/refile', body: { expenseId: 'e2' } }]));
    expect(await screen.findByText('Receipt moved')).toBeInTheDocument();
  });

  it('filters the list by what is typed', async () => {
    const user = userEvent.setup();
    renderUploader();
    await user.click(screen.getByRole('button', { name: /Move receipt/ }));
    await screen.findByRole('menuitem', { name: /Bakery/ });
    await user.type(screen.getByRole('searchbox', { name: 'Find an expense' }), 'tax');
    expect(screen.queryByRole('menuitem', { name: /Bakery/ })).toBeNull();
    expect(screen.getByRole('menuitem', { name: /Taxi/ })).toBeInTheDocument();
  });

  it('Back to To review sends null', async () => {
    const user = userEvent.setup();
    renderUploader();
    await user.click(screen.getByRole('button', { name: /Move receipt/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Back to To review' }));
    await waitFor(() => expect(refileCalls().map((c) => c.body)).toEqual([{ expenseId: null }]));
  });

  it('a closed month says which month; the receipt stays', async () => {
    refileAnswer = () => ok({ error: { code: 'PERIOD_CLOSED', message: 'closed', details: { month: '2026-10', closedThrough: '2026-10' } } }, 409);
    const user = userEvent.setup();
    renderUploader();
    await user.click(screen.getByRole('button', { name: /Move receipt/ }));
    await user.click(await screen.findByRole('menuitem', { name: /Bakery/ }));
    expect(await screen.findByText('2026-10 is closed')).toBeInTheDocument();
    expect(screen.getByText('cafe.pdf')).toBeInTheDocument();
  });

  it('no Move on a locked expense, nor where the library is off', () => {
    renderUploader({ readOnly: true });
    expect(screen.queryByRole('button', { name: /Move receipt/ })).toBeNull();
  });

  it('no Move without canRefile (signed out, or the library off)', () => {
    renderUploader({ canRefile: false });
    expect(screen.queryByRole('button', { name: /Move receipt/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });
});
