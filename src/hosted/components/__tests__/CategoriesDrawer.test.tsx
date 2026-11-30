import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { CATEGORIES_LIST, CATEGORIES_NEW } from '../../data/filters';
import { CategoriesDrawer } from '../CategoriesDrawer';

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));

const fetchMock = vi.fn();
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, details?: unknown) => ok({ error: { code, message: code, details: details ?? null, requestId: 'r' } }, status);

const cat = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, presetKey: null, color: null, archived: false, expenseCount: 0, version: 1, createdAt: '', updatedAt: '', ...extra });

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

function Host({ onClose }: { onClose: () => void }) {
  const [pane, setPane] = useState(CATEGORIES_LIST);
  return <CategoriesDrawer profileId="org-1" pane={pane} onPane={setPane} onList={() => setPane(CATEGORIES_LIST)} onNew={() => setPane(CATEGORIES_NEW)} onClose={onClose} />;
}

function renderHost() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <Host onClose={onClose} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onClose };
}

describe('CategoriesDrawer (MUT-964)', () => {
  it('lists categories with counts, archived ones below, and the empty state', async () => {
    fetchMock.mockResolvedValue(ok({ items: [cat('a', 'Car', { expenseCount: 42 }), cat('b', 'Hospitality', { archived: true })] }));
    renderHost();
    await screen.findByText('Car');
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.getByText('Hospitality')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy();
  });

  it('shows the empty state with New category', async () => {
    fetchMock.mockResolvedValue(ok({ items: [] }));
    renderHost();
    await screen.findByText('No categories yet');
  });

  it('creates a category from the New pane and returns to the list', async () => {
    const user = userEvent.setup();
    let posted: unknown = null;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const method = (init.method ?? 'GET').toUpperCase();
      if (method === 'POST') {
        posted = JSON.parse(String(init.body));
        return ok(cat('n', 'Courier'), 201);
      }
      return ok({ items: [cat('a', 'Car')] });
    });
    renderHost();
    await screen.findByText('Car');
    await user.click(screen.getByRole('button', { name: /New category/ }));
    await user.type(screen.getByLabelText('Name'), 'Courier');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toEqual({ name: 'Courier' }));
    await screen.findByRole('list', { name: 'Categories' });
  });

  it('says the name is taken on 409 CATEGORY_NAME_TAKEN', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init: RequestInit = {}) =>
      (init.method ?? 'GET').toUpperCase() === 'POST' ? fail(409, 'CONFLICT', { reason: 'CATEGORY_NAME_TAKEN' }) : ok({ items: [cat('a', 'Car')] }),
    );
    renderHost();
    await screen.findByText('Car');
    await user.click(screen.getByRole('button', { name: /New category/ }));
    await user.type(screen.getByLabelText('Name'), 'Car');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Name already used');
  });

  it('archives in place from the Edit pane after a footer confirm, never deleting', async () => {
    const user = userEvent.setup();
    const calls: Array<{ method: string; body: unknown; ifMatch: string | null }> = [];
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      const method = (init.method ?? 'GET').toUpperCase();
      if (method === 'GET') return ok({ items: [cat('a', 'Car', { expenseCount: 3 })] });
      calls.push({ method, body: JSON.parse(String(init.body)), ifMatch: new Headers(init.headers).get('if-match') });
      return ok(cat('a', 'Car', { archived: true, version: 2 }));
    });
    renderHost();
    await screen.findByText('Car');
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByText('3 expenses')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    const confirm = await screen.findByRole('group');
    expect(within(confirm).getByText('Archive “Car”?')).toBeTruthy();
    await user.click(within(confirm).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'PATCH', body: { archived: true }, ifMatch: expect.stringContaining('1') }]));
  });
});
