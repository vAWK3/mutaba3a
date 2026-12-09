import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { markTabMomentUsed } from '../../../moments/momentSession';
import { page } from '../../../pages/__tests__/fixtures';

/**
 * MUT-1432 (help pattern, pick A): the empty Expenses page's one quiet guide row through the real portal, /v1 stubbed.
 * Which guide each page offers is `pageGuides`; this is when the row shows and what Hide, Undo and the row do.
 */
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const WIDE = (query: string) => ({ matches: query.includes('min-width: 760px'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} });
const prefs = (tipsLevel: 'normal' | 'off') => ({ tips: tipsLevel !== 'off', tipsLevel });
const stopped = { 'emptyGuide.expenses': { timesShown: 1, hiddenUntil: null, lastAnswer: 'stop', stoppedAt: '2026-12-01T00:00:00.000Z', due: false } };
const EXPENSE = { id: 'e1', occurredOn: '2026-10-01', amount: '45.50', currency: 'ILS', title: 'Office supplies', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: 'u1', version: 1, createdAt: '', updatedAt: '' };

function portal({ wide = true, stoppedKeys = {}, tipsLevel = 'normal' as 'normal' | 'off', expenses = [] as unknown[], routes = {} as Record<string, Handler> } = {}) {
  if (wide) vi.stubGlobal('matchMedia', WIDE);
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile()])),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/expenses': () => ok(page(expenses)),
    'GET /v1/me/prompts': () => ok({ prompts: stoppedKeys }),
    'GET /v1/me/reminders': () => ok(prefs(tipsLevel)),
    'POST /v1/me/prompts/emptyGuide.expenses/answer': (request: StubRequest) => ok({ timesShown: 1, hiddenUntil: null, lastAnswer: request.body.answer, stoppedAt: request.body.answer === 'stop' ? '2026-12-08T10:00:00.000Z' : null, due: request.body.answer !== 'stop' }),
    ...routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/expenses`), api };
}
const answers = (calls: StubRequest[]) => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/prompts/emptyGuide.expenses/answer').map((c) => c.body.answer);
const settle = async () => {
  await screen.findByRole('heading', { name: 'No expenses recorded on this profile yet' });
  await new Promise((resolve) => setTimeout(resolve, 50));
};

describe('the empty page guide row (MUT-1432)', () => {
  it('shows the guide icon row with the guide title under the empty Expenses page on a wide screen', async () => {
    portal();
    const row = await screen.findByTestId('empty-guide');
    expect(row).toHaveTextContent('Receipts by email');
    expect(screen.getByRole('button', { name: 'Hide guide' })).toBeInTheDocument();
  });

  it.each([
    ['below 760 px', { wide: false }],
    ['once the person hid it', { stoppedKeys: stopped }],
    ['while Tips are Off', { tipsLevel: 'off' as const }],
    ['on a page with data', { expenses: [EXPENSE] }],
  ])('does not show %s', async (_name, options) => {
    portal(options);
    if (options.expenses) await screen.findByRole('table', { name: 'Expenses' });
    else await settle();
    expect(screen.queryByTestId('empty-guide')).toBeNull();
  });

  it('does not show in a tab session where a Tip card was drawn', async () => {
    markTabMomentUsed('tip.scan');
    portal();
    await settle();
    expect(screen.queryByTestId('empty-guide')).toBeNull();
  });

  it('a page that has data answers stop once, so the row never comes back', async () => {
    const { api } = portal({ expenses: [EXPENSE] });
    await screen.findByRole('table', { name: 'Expenses' });
    await waitFor(() => expect(answers(api.calls)).toEqual(['stop']));
  });

  it('a page that had data already is not answered again', async () => {
    const { api } = portal({ expenses: [EXPENSE], stoppedKeys: stopped });
    await screen.findByRole('table', { name: 'Expenses' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(answers(api.calls)).toEqual([]);
  });

  it('pressing the row opens the guide and leaves the row in place', async () => {
    const { user, router } = portal();
    await user.click(await screen.findByTestId('empty-guide-open'));
    await waitFor(() => expect(locationOf(router)).toContain('guide=receipts-by-email'));
    expect(screen.getByTestId('empty-guide')).not.toHaveAttribute('inert');
  });

  it('Hide saves a stop, collapses the row, moves focus to the first way to act and offers Undo, which brings it back', async () => {
    const { user, api } = portal();
    await user.click(await screen.findByRole('button', { name: 'Hide guide' }));
    await waitFor(() => expect(answers(api.calls)).toEqual(['stop']));
    expect(screen.getByTestId('empty-guide')).toHaveClass('is-hidden');
    expect(screen.getByTestId('way-type')).toHaveFocus();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(answers(api.calls)).toEqual(['stop', 'undo']));
    expect(screen.getByTestId('empty-guide')).not.toHaveClass('is-hidden');
  });
});
