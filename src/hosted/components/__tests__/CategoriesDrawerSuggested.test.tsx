import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { CATEGORIES_LIST } from '../../data/filters';
import { CategoriesDrawer } from '../CategoriesDrawer';

/** MUT-2139: Suggested shows in the Categories drawer whenever the server has offers, an empty list included. */
const fetchMock = vi.fn();
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

vi.mock('../../session/me', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../session/me')>();
  return { ...actual, useMeOrNull: () => ({ user: { features: ['category_setup'] }, profiles: [] }) as never, useOptionalProfile: () => null };
});

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const offers = { groups: [], templates: [{ key: 'general', add: [{ presetKey: 'employee_expenses', name: 'Employee expenses', group: { key: 'workers', order: 2, name: 'Workers' }, categoryId: null }], restore: [] }] };

function renderDrawer(categories: unknown[], offered: unknown) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => (String(input).includes('/offers') ? ok(offered) : ok({ items: categories })));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <CategoriesDrawer profileId="org-1" pane={CATEGORIES_LIST} onPane={() => {}} onList={() => {}} onNew={() => {}} onClose={() => {}} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

describe('CategoriesDrawer Suggested when empty', () => {
  it('shows Suggested and keeps New category when the list is empty and there are offers', async () => {
    renderDrawer([], offers);
    const region = await screen.findByRole('region', { name: 'Suggested' });
    expect(within(region).getByText('Employee expenses')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New category' })).toBeTruthy();
  });

  it('shows only the empty state when the list is empty and nothing is offered', async () => {
    renderDrawer([], { groups: [], templates: [{ key: 'general', add: [], restore: [] }] });
    await screen.findByText('No categories yet');
    expect(screen.queryByRole('region', { name: 'Suggested' })).toBeNull();
  });
});
