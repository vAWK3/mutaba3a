import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { dismissedKey, GET_STARTED_WINDOW_DAYS } from '../../data/getStartedRules';

/** MUT-788: Home's Get started card. Two items with ticks; shown for 14 days after the business is created. */

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const CUSTOMER = { id: '33333333-3333-4333-8333-333333333333', name: 'Layla' };
const EXPENSE = { id: '44444444-4444-4444-8444-444444444444' };

function business(createdAt: string, type: 'BUSINESS' | 'PERSONAL' = 'BUSINESS') {
  return profile({ id: ORG_A, name: 'Nour Trading', type, owned: true, createdAt });
}

function routes(home = business(daysAgo(1)), data: { customers?: unknown[]; expenses?: unknown[] } = {}): Record<string, Handler> {
  return {
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(me([home])),
    'GET /v1/customers': () => ok({ items: data.customers ?? [], nextCursor: null }),
    'GET /v1/expenses': () => ok({ items: data.expenses ?? [], nextCursor: null }),
  };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Home with the Get started card (D)', () => {
  it('D1 a new business shows "Get started" with its two items, neither done', async () => {
    stubApi(routes());
    renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('heading', { name: 'Get started' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a client' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Record an expense' })).toBeInTheDocument();
    expect(screen.queryByText('Done')).toBeNull();
  });

  it('D2 "Record an expense" opens the expense drawer on the expenses page', async () => {
    stubApi(routes());
    renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('link', { name: 'Record an expense' })).toHaveAttribute('href', `/p/${ORG_A}/expenses?newExpense=true`);
  });

  it('D3 "Add a client" opens the add-client drawer on the clients page', async () => {
    stubApi(routes());
    renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('link', { name: 'Add a client' })).toHaveAttribute('href', `/p/${ORG_A}/clients?newClient=true`);
  });

  it('D4 a personal profile never shows the card', async () => {
    stubApi(routes(business(daysAgo(1), 'PERSONAL')));
    renderPortal(`/p/${ORG_A}`);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Get started' })).toBeNull());
  });

  it('D5 Close hides the card and it stays hidden on this browser', async () => {
    stubApi(routes());
    const { user } = renderPortal(`/p/${ORG_A}`);
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('heading', { name: 'Get started' })).toBeNull();
    expect(localStorage.getItem(dismissedKey(ORG_A))).toBe('1');
  });

  it('G1 a client already added ticks "Add a client"; the card stays for the other item', async () => {
    stubApi(routes(business(daysAgo(1)), { customers: [CUSTOMER] }));
    renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add a client' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Record an expense' })).toBeInTheDocument();
  });

  it('G2 both items done: the card goes', async () => {
    stubApi(routes(business(daysAgo(1)), { customers: [CUSTOMER], expenses: [EXPENSE] }));
    renderPortal(`/p/${ORG_A}`);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Get started' })).toBeNull());
  });

  it('G3 the card stays for 14 days after the business was created, then goes', async () => {
    stubApi(routes(business(daysAgo(GET_STARTED_WINDOW_DAYS - 1))));
    const first = renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('heading', { name: 'Get started' })).toBeInTheDocument();
    first.unmount();
  });

  it('G4 after the window the card is gone', async () => {
    stubApi(routes(business(daysAgo(GET_STARTED_WINDOW_DAYS + 1))));
    renderPortal(`/p/${ORG_A}`);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Get started' })).toBeNull());
  });

  it('G5 without a close, the card comes back on the next visit inside the window (persists across reloads)', async () => {
    stubApi(routes());
    const first = renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('heading', { name: 'Get started' })).toBeInTheDocument();
    first.unmount();
    renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('heading', { name: 'Get started' })).toBeInTheDocument();
  });
});
