import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile } from '../../api/client';

/**
 * MUT-305 (firm-books plan DR2, approved 2026-10-19): a firm SUBMITTER's portal is their Expenses. The pill shows
 * Spent alone, the profile opens on Expenses, a page their role doesn't have sends them there, and Groups is not a tab.
 * An OWNER or BOOKKEEPER keeps the whole portal.
 */

const EMPTY = ok({ items: [], nextCursor: null });
const SUBMITTER = profile({ firm: true, role: 'SUBMITTER', access: { expenses: 'read-write', customers: 'read', payments: 'none', capture: 'none', summaries: 'none' } });
const BOOKKEEPER = profile({ firm: true, role: 'BOOKKEEPER' });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, who: HostedProfile) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([who])),
    ...emptyProfileRoutes(),
    'GET /v1/expenses': () => EMPTY,
    'GET /v1/expense-groups': () => EMPTY,
    'GET /v1/customers': () => EMPTY,
    'GET /v1/conversions': () => EMPTY,
  });
  return { ...renderPortal(path), api };
}

const pillItems = async () =>
  within(await screen.findByRole('navigation', { name: 'Sections' }))
    .getAllByRole('link')
    .map((link) => link.getAttribute('aria-label') ?? link.textContent);

describe('a firm submitter', () => {
  it('sees Expenses alone in the pill', async () => {
    portal(`/p/${ORG_A}/expenses`, SUBMITTER);
    expect(await pillItems()).toEqual(['Expenses']);
  });

  it.each(['', '/owed', '/receivables', '/payments', '/clients', '/conversions', '/documents', '/reports', '/expenses/groups'])('opening %s lands on Expenses', async (segment) => {
    const { router } = portal(`/p/${ORG_A}${segment}`, SUBMITTER);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses`));
  });

  it('never asks for the firm’s summaries on the way in', async () => {
    const { router, api } = portal(`/p/${ORG_A}`, SUBMITTER);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses`));
    expect(api.count('GET /v1/summaries/organization')).toBe(0);
  });

  it('has a ✦ More corner with the Expense tile (MUT-1935) and Reports only (no Groups, no Currency exchange)', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`, SUBMITTER);
    await user.click(await screen.findByRole('button', { name: 'Special features' }));
    expect((await screen.findAllByRole('menuitem')).map((row) => row.textContent)).toEqual(['Expense', 'Reports']);
  });
});

describe('a firm bookkeeper', () => {
  it('keeps the whole pill and home, with Firm in the profile chip (MUT-1430)', async () => {
    const { router } = portal(`/p/${ORG_A}`, BOOKKEEPER);
    expect(await pillItems()).toEqual(['Home', 'Income', 'Expenses', 'Customers']);
    expect(locationOf(router)).toBe(`/p/${ORG_A}`);
  });
});
