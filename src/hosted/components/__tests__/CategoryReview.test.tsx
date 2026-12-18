import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CategoryReview } from '../categoryPicker/CategoryReview';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-2139: Your categories: a template, ✕ with Undo, Skip, and one review write on Next. */
const fetchMock = vi.fn();
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const workplace = { key: 'workplace', order: 1, name: 'Workplace' };
const animals = { key: 'animals', order: 9, name: 'Animals' };
const other = { key: 'other', order: 99, name: 'Other' };
const cat = (id: string, name: string, g: typeof workplace, icon: string, presetKey: string | null) => ({ id, name, presetKey, otherNames: [], color: null, archived: false, group: g, icon, version: 1, createdAt: '', updatedAt: '' });
const list = [cat('rent', 'Office Rent', workplace, 'workplace', 'office_rent'), cat('other', 'Other', other, 'tag', 'other')];
const entry = (presetKey: string, name: string, categoryId: string | null) => ({ presetKey, name, group: animals, categoryId });
const offers = {
  groups: [
    { key: 'workplace', kind: 'general', order: 1, name: 'Workplace', icon: 'workplace' },
    { key: 'animals', kind: 'specific', order: 9, name: 'Animals', icon: 'animals' },
    { key: 'other', kind: 'general', order: 99, name: 'Other', icon: 'tag' },
  ],
  reviewedAt: null,
  templates: [
    { key: 'general', name: 'General business & retail', add: [], restore: [], off: [] },
    { key: 'farm_livestock', name: 'Farm & livestock', add: [entry('feed', 'Feed', null)], restore: [], off: [entry('office_rent', 'Office Rent', 'rent')] },
  ],
};

let posted: { path: string; body: unknown }[] = [];
beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  posted = [];
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    if ((init.method ?? 'GET').toUpperCase() === 'POST') {
      posted.push({ path, body: JSON.parse(String(init.body)) });
      return ok({ added: [], restored: [], archived: [], reviewedAt: '2026-12-18T10:00:00Z' });
    }
    return path.endsWith('/offers') ? ok(offers) : ok({ items: list });
  });
});
afterEach(() => vi.unstubAllGlobals());

function renderReview() {
  const onFinished = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <CategoryReview profileId="org-1" entry="signup" onFinished={onFinished} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onFinished };
}

describe('CategoryReview', () => {
  it('Farm & livestock adds Feed and strikes Office Rent; Next sends the one review write', async () => {
    const user = userEvent.setup();
    const { onFinished } = renderReview();
    await user.click(await screen.findByRole('button', { name: 'Farm & livestock' }));
    expect(await screen.findByText('Feed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo: Office Rent' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(onFinished).toHaveBeenCalled());
    expect(posted).toEqual([{ path: '/v1/expense-categories/review', body: { outcome: 'done', add: ['feed'], restore: [], archive: ['rent'] } }]);
  });

  it('Undo keeps a struck category; Other has no ✕', async () => {
    const user = userEvent.setup();
    const { onFinished } = renderReview();
    await user.click(await screen.findByRole('button', { name: 'Farm & livestock' }));
    await user.click(await screen.findByRole('button', { name: 'Undo: Office Rent' }));
    expect(screen.queryByRole('button', { name: /Other/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(onFinished).toHaveBeenCalled());
    expect((posted[0].body as { archive: string[] }).archive).toEqual([]);
  });

  it('Skip in one tap writes only the stamp', async () => {
    const user = userEvent.setup();
    const { onFinished } = renderReview();
    await user.click(await screen.findByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(onFinished).toHaveBeenCalled());
    expect(posted).toEqual([{ path: '/v1/expense-categories/review', body: { outcome: 'skipped', add: [], archive: [], restore: [] } }]);
  });

  it('adds a typed name in a group with Enter, created under that group at Next', async () => {
    const user = userEvent.setup();
    const { onFinished } = renderReview();
    await screen.findByRole('button', { name: 'Skip' });
    await user.click((await screen.findAllByRole('button', { name: '+ Add' }))[0]);
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Stationery{Enter}');
    expect(await screen.findByText('Stationery')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(onFinished).toHaveBeenCalled());
    expect(posted[0]).toEqual({ path: '/v1/expense-categories', body: { name: 'Stationery', groupKey: 'workplace' } });
  });
});
