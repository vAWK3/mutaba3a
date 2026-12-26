import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { BillingEntitlement, HostedProfile, Me } from '../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { resetCameFrom } from '../nav/cameFrom';

/** MUT-2540: the frame with `portal_nav` on, driven through the real router. */
const NAV = ['portal_nav', 'review_inbox', 'budget', 'projects_v2', 'expense_events'];
const EMPTY = ok({ items: [], nextCursor: null });
const LOCKED: BillingEntitlement = { state: 'LOCKED', source: 'TRIAL', tier: 'FREELANCER', until: null };
const waiting = (total: number) => ({ status: 'ok', failed: [], total, groups: [], generatedAt: '2026-12-24T08:00:00.000Z' });
const studio = profile({ id: ORG_A, name: 'Rimal Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });
const other = profile({ id: ORG_B, name: 'Nasser Law', owned: true, type: 'BUSINESS', writerOfRecord: null });

beforeEach(() => {
  resetCameFrom();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function person(profiles: HostedProfile[], features = NAV): Me {
  const body = me(profiles);
  body.user.features = features;
  return body;
}
function portal(path: string, body: Me = person([studio, other]), routes: Record<string, Handler> = {}) {
  stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(body),
    'GET /v1/expenses': () => EMPTY.clone(),
    'GET /v1/expense-groups': () => EMPTY.clone(),
    'GET /v1/conversions': () => EMPTY.clone(),
    'GET /v1/bank-statements': () => ok({ items: [] }),
    'GET /v1/review/counts': () => ok({ total: 0 }),
    'GET /v1/review': () => EMPTY.clone(),
    'GET /v1/waiting': () => ok(waiting(0)),
    ...routes,
  });
  return renderPortal(path);
}
const narrow = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
const sidebar = () => screen.findByRole('navigation', { name: 'Sections' });
const names = (nav: HTMLElement) => within(nav).getAllByRole('link').map((link) => link.querySelector('.hp-nav-name')?.textContent);

describe('off', () => {
  it('is the pill and the ✦ corner, and /business is not a page', async () => {
    const { router } = portal(`/p/${ORG_A}/business`, person([studio], ['review_inbox']));
    expect(await screen.findByRole('button', { name: 'Special features' })).toBeInTheDocument();
    expect(document.querySelector('.hp-sidebar, .hp-topbar')).toBeNull();
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
  });
});

describe('the sidebar', () => {
  it('lists the places in groups, lights the open one, and replaces the pill and ✦', async () => {
    portal(`/p/${ORG_A}/projects`);
    const nav = await sidebar();
    expect(names(nav)).toEqual(['Home', 'Waiting for you', 'Unassigned', 'Income', 'Expenses', 'Statements', 'Currency exchange', 'Customers', 'Suppliers', 'Reports', 'Budget', 'Projects', 'Events', 'Business']);
    expect(within(nav).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Money', 'People', 'Plan']);
    expect(within(nav).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual(['Projects']);
    expect(screen.queryByRole('button', { name: 'Special features' })).toBeNull();
    expect(document.querySelector('.hp-pill')).toBeNull();
  });

  it('counts what waits, and says the count', async () => {
    portal(`/p/${ORG_A}/owed`, undefined, { 'GET /v1/waiting': () => ok(waiting(4)) });
    expect(await within(await sidebar()).findByRole('link', { name: 'Waiting for you, 4' })).toHaveAttribute('href', `/p/${ORG_A}/waiting`);
  });

  it('shows no count when the count cannot be read, and the places stay', async () => {
    portal(`/p/${ORG_A}/owed`, undefined, { 'GET /v1/waiting': () => fail(500, 'INTERNAL') });
    expect(await within(await sidebar()).findByRole('link', { name: 'Waiting for you' })).toBeInTheDocument();
  });

  it('leaves Statements out where the server has them off', async () => {
    portal(`/p/${ORG_A}/owed`, undefined, { 'GET /v1/bank-statements': () => fail(404, 'NOT_FOUND') });
    await waitFor(async () => expect(names(await sidebar())).not.toContain('Statements'));
  });

  it('gives a submitter their expenses and what came back to them', async () => {
    portal(`/p/${ORG_A}/expenses`, person([profile({ role: 'SUBMITTER' })]));
    expect(names(await sidebar())).toEqual(['Expenses', 'Waiting for you']);
  });

  it('gives a locked profile only Business, and its page still opens', async () => {
    portal(`/p/${ORG_A}/business`, { ...person([{ ...studio, billing: LOCKED }]), billingStanding: 'locked' } as Me);
    expect(names(await sidebar())).toEqual(['Business']);
    expect(await screen.findByTestId('business-page')).toBeInTheDocument();
  });

  it('reads right to left in Arabic with the approved words', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    const body = person([studio]);
    body.user.locale = 'ar';
    portal(`/p/${ORG_A}/projects`, body);
    const nav = await screen.findByRole('navigation', { name: 'الأقسام' });
    expect(names(nav).slice(-1)).toEqual(['المصلحة']);
    expect(document.documentElement.dir).toBe('rtl');
  });
});

describe('a narrow screen', () => {
  it('has a bar with the first places and every place behind All', async () => {
    narrow();
    const { user, router } = portal(`/p/${ORG_A}/owed`);
    const bar = await sidebar();
    expect(names(bar)).toEqual(['Home', 'Income', 'Expenses']);
    await user.click(within(bar).getByRole('button', { name: 'All places' }));
    const all = await screen.findByRole('dialog', { name: 'All places' });
    expect(names(all)).toContain('Budget');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'All places' })).toBeNull();
    expect(within(bar).getByRole('button', { name: 'All places' })).toHaveFocus();
    await user.click(within(bar).getByRole('button', { name: 'All places' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'All places' })).getByRole('link', { name: 'Projects' }));
    expect(locationOf(router)).toBe(`/p/${ORG_A}/projects`);
    expect(screen.queryByRole('dialog', { name: 'All places' })).toBeNull();
  });
});

describe('the switcher', () => {
  it('only switches, and keeps the place', async () => {
    const { user, router } = portal(`/p/${ORG_A}/budget`);
    await user.click(await screen.findByRole('button', { name: 'Profile: Rimal Studio' }));
    const sheet = await screen.findByRole('dialog', { name: 'Switch' });
    expect(within(sheet).queryByRole('button', { name: /settings/ })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: /Nasser Law/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}/budget`));
  });

  it('has the accountant’s desk, whose sidebar is its own', async () => {
    const body = person([studio]);
    body.user.roles = { business: true, accountant: true };
    const { user, router } = portal(`/p/${ORG_A}/owed`, body, { 'GET /v1/accountant-clients': () => ok({ items: [] }), 'GET /v1/clients/waiting': () => ok(waiting(2)) });
    await user.click(await screen.findByRole('button', { name: 'Profile: Rimal Studio' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Switch' })).getByRole('button', { name: /Client books/ }));
    await waitFor(() => expect(locationOf(router)).toBe('/client-books'));
    await waitFor(async () => expect(names(await sidebar())).toEqual(['Waiting for you', 'Clients']));
    expect(within(await sidebar()).getByRole('link', { name: 'Waiting for you, 2' })).toHaveAttribute('href', '/client-books/waiting');
  });
});

describe('Business', () => {
  it('leads to today’s pages, and Back returns to it', async () => {
    const { user, router } = portal(`/p/${ORG_A}/business`);
    const page = await screen.findByTestId('business-page');
    await user.click(within(page).getByRole('link', { name: /^Details/ }));
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/profiles/${ORG_A}/details`);
    const settings = await screen.findByTestId('profile-page');
    await user.click(within(settings).getByRole('link', { name: /Back/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/business`));
  });

  it('has one Team card on a Malafat business, with Employees and Accountant apart (MUT-2618)', async () => {
    const synced = profile({ id: ORG_A, name: 'Haddad Law', owned: true, type: null, business: true, role: 'OWNER', team: true, managedInMalafat: true, writerOfRecord: 'MALAFAT' } as Partial<HostedProfile>);
    portal(`/p/${ORG_A}/business`, { ...person([synced], [...NAV, 'payroll', 'accountant_access']), clients: [] });
    const page = await screen.findByTestId('business-page');
    expect(within(page).getByRole('link', { name: 'Team' })).toHaveAttribute('href', `/p/${ORG_A}/firm`);
    expect(within(page).queryByRole('link', { name: /Members/ })).toBeNull();
    // MUT-2617: each card says its state (the summary), not who it is for
    expect(within(page).getByRole('link', { name: /^Employees/ })).toBeInTheDocument();
    expect(within(page).getByRole('link', { name: /^Accountant/ })).toBeInTheDocument();
  });

  it('is not a page of Personal', async () => {
    const { router } = portal(`/p/${ORG_A}/business`, person([profile({ type: 'PERSONAL', isPersonalDefault: true, owned: true })]));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
  });
});

describe('Settings', () => {
  it('returns to the page it was opened from, filters kept, and signs out in one press', async () => {
    const { user, router } = portal(`/p/${ORG_A}/projects?back=x`);
    await sidebar();
    const from = locationOf(router);
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    const page = await screen.findByTestId('settings');
    expect(within(page).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(within(page).queryByRole('link', { name: /Rimal Studio settings/ })).toBeNull();
    await user.click(within(page).getByRole('link', { name: /Back/ }));
    await waitFor(() => expect(locationOf(router)).toBe(from));
  });

  it('keeps Personal’s own settings, which has no Business page', async () => {
    portal(`/p/${ORG_A}/settings`, person([profile({ name: 'Nour', type: 'PERSONAL', isPersonalDefault: true, owned: true })]));
    expect(await screen.findByRole('link', { name: /Nour settings/ })).toHaveAttribute('href', `/p/${ORG_A}/profiles/${ORG_A}`);
  });
});

describe('You (MUT-2455)', () => {
  const you = profile({ id: ORG_B, name: 'Nour', type: 'PERSONAL', isPersonalDefault: true, owned: true, writerOfRecord: null });
  const one = () => ok({ items: [{ id: 'x' }], nextCursor: null });
  const hidden = (body: Me): Me => ({ ...body, user: { ...body.user, personalHidden: true } });

  it('has its own places, without a business’s', async () => {
    portal(`/p/${ORG_B}/budget`, person([you, studio]));
    const nav = await sidebar();
    await waitFor(() => expect(names(nav)).toEqual(['Home', 'Waiting for you', 'Budget', 'Events', 'Reports', 'Expenses', 'Income', 'Statements', 'Currency exchange']));
    expect(await screen.findByRole('button', { name: 'Profile: You' })).toBeInTheDocument();
  });

  it('shows Customers and Projects where it has them', async () => {
    portal(`/p/${ORG_B}/budget`, person([you]), { 'GET /v1/customers': one, 'GET /v1/projects': one });
    await waitFor(async () => expect(names(await sidebar())).toEqual(expect.arrayContaining(['Customers', 'Projects'])));
  });

  it('keeps its bar full without Goals', async () => {
    narrow();
    portal(`/p/${ORG_B}/budget`, person([you]));
    expect(names(await sidebar())).toEqual(['Home', 'Income', 'Expenses']);
  });

  it('comes first in the switcher, then the businesses, though it was hidden before', async () => {
    const { user, router } = portal(`/p/${ORG_A}/projects`, hidden(person([studio, you])));
    await user.click(await screen.findByRole('button', { name: 'Profile: Rimal Studio' }));
    const sheet = await screen.findByRole('dialog', { name: 'Switch' });
    expect([...sheet.querySelectorAll('[data-profile-row] [dir="auto"]')].map((row) => row.textContent)).toEqual(['You', 'Rimal Studio']);
    expect(within(sheet).getByRole('heading', { name: 'Businesses' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Add a business' })).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Show personal expenses' })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: /^You/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}`));
  });

  it('has no Hide switch in its settings', async () => {
    portal(`/p/${ORG_B}/profiles/${ORG_B}`, person([you, studio]));
    await screen.findByTestId('profile-page');
    expect(screen.queryByRole('switch', { name: 'Hide personal expenses' })).toBeNull();
  });

  it('is where a person with no business lands, hidden or not', async () => {
    const { router } = portal('/', hidden(person([you])));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}`));
  });

  it.each(['/clients', '/projects', '/reports', '/budget', '/owed', '/expenses', '/events', '/statements', '/conversions', '/waiting', '/settings'])('still opens %s, in the sidebar or not', async (path) => {
    const { router } = portal(`/p/${ORG_B}${path}`, person([you, studio]));
    await sidebar();
    expect(router.state.location.pathname).toBe(`/p/${ORG_B}${path}`);
  });
});
