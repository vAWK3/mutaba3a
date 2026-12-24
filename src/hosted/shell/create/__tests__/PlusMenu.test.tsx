import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import type { HostedProfile, IssuingSetup } from '../../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { resetQuickEntry } from '../../../analytics/quickEntryAnalytics';
import { resetCameFrom } from '../../nav/cameFrom';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2541: + opens each form over the page the person is on, and closing it is back there. */
const EMPTY = () => ok({ items: [], nextCursor: null });
const READY: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const OWNER = profile({ name: 'Rimal Studio', owned: true, type: 'BUSINESS', writerOfRecord: null, role: 'OWNER', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: false } });

function portal(path: string, options: { features?: string[]; open?: HostedProfile; standing?: 'read_only'; routes?: Record<string, Handler> } = {}) {
  const body = { ...me([options.open ?? OWNER]), ...(options.standing ? { billingStanding: options.standing } : {}) };
  body.user.features = ['portal_nav', 'invoicing', 'invoice_inbox', 'expense_events', ...(options.features ?? [])];
  stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(body),
    'GET /v1/issuing/setup': () => ok(READY),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/tax-authority': () => ok({ state: 'none', connectedAt: null, until: null, environment: null, plan: { allowed: true, nextPlan: null } }),
    'GET /v1/income-invoices/counts': () => ok({ toReview: 0, reading: 0 }),
    'GET /v1/income-invoices': EMPTY,
    'GET /v1/expenses': EMPTY,
    'GET /v1/expense-groups': EMPTY,
    'GET /v1/conversions': EMPTY,
    'GET /v1/summaries/verdict': () => new Promise<Response>(() => {}),
    ...options.routes,
  });
  return renderPortal(path);
}
type User = ReturnType<typeof renderPortal>['user'];
const pick = async (user: User, name: string) => {
  await user.click(await screen.findByRole('button', { name: 'New' }));
  await user.click(await within(await screen.findByRole('menu', { name: 'New' })).findByRole('menuitem', { name }));
};

beforeEach(() => {
  trackPortal.mockClear();
  resetQuickEntry();
  resetCameFrom();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the menu', () => {
  it('only creates: no page is in it', async () => {
    const { user } = portal(`/p/${ORG_A}/owed`);
    await user.click(await screen.findByRole('button', { name: 'New' }));
    const menu = await screen.findByRole('menu', { name: 'New' });
    await within(menu).findByRole('menuitem', { name: 'Invoice or receipt' });
    expect(within(menu).queryByRole('link')).toBeNull();
    for (const page of ['Reports', 'Budget', 'Projects', 'Events']) expect(within(menu).queryByRole('menuitem', { name: page })).toBeNull();
    expect(trackPortal).toHaveBeenCalledWith('create_menu_opened', { place: 'income' });
  });

  it('is walked with the arrows, and Escape gives focus back to the button', async () => {
    const { user } = portal(`/p/${ORG_A}/owed`);
    const button = await screen.findByRole('button', { name: 'New' });
    await user.click(button);
    const menu = await screen.findByRole('menu', { name: 'New' });
    await waitFor(() => expect(within(menu).getAllByRole('menuitem')).toContain(document.activeElement));
    await user.keyboard('{End}');
    expect(within(menu).getByRole('menuitem', { name: 'Allocation number' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(button).toHaveFocus();
  });

  it('makes on You only what is the person’s own, and a customer where it has some (MUT-2455)', async () => {
    const you = { ...OWNER, name: 'Nour', type: 'PERSONAL', isPersonalDefault: true, access: { ...OWNER.access, bills: 'read-write' } } as HostedProfile;
    const { user } = portal(`/p/${ORG_A}/budget`, { open: you, features: ['budget', 'bills', 'cheques', 'projects_v2'], routes: { 'GET /v1/customers': () => ok({ items: [{ id: 'c' }], nextCursor: null }) } });
    await user.click(await screen.findByRole('button', { name: 'New' }));
    const menu = await screen.findByRole('menu', { name: 'New' });
    await within(menu).findByRole('menuitem', { name: 'Customer' });
    const shown = within(menu).getAllByRole('menuitem').map((item) => item.textContent);
    expect(shown).toEqual(expect.arrayContaining(['Income', 'Expense', 'Currency exchange', 'Event']));
    for (const name of ['Invoice or receipt', 'Bill', 'Cheque in', 'Cheque out', 'Supplier', 'Employee', 'Project', 'Allocation number', 'From another program']) expect(shown, name).not.toContain(name);
  });

  it('is not offered on a read-only profile, nor on the person’s pages without one', async () => {
    portal(`/p/${ORG_A}/owed`, { open: { ...OWNER, billing: { state: 'READ_ONLY', source: 'TRIAL', tier: 'FREELANCER', until: null } }, standing: 'read_only' });
    await screen.findByRole('navigation', { name: 'Sections' });
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
  });
});

describe('a form over the page', () => {
  it('opens over the page, closes back to it, and is counted once', async () => {
    const { user, router } = portal(`/p/${ORG_A}/budget?month=2026-12`, { features: ['budget'] });
    await pick(user, 'Expense');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/budget`));
    expect(locationOf(router)).toContain('create=expense');
    const form = await screen.findByRole('dialog');
    expect(trackPortal).toHaveBeenCalledWith('more_item_opened', { item: 'expense', entry_point: 'plus' });
    await user.click(within(form).getAllByRole('button', { name: /Close|Cancel/ })[0]!);
    await waitFor(() => expect(locationOf(router)).not.toContain('create'));
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/budget`);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('quick_entry_completed', { item: 'expense', outcome: 'cancelled', entry_point: 'plus' }));
  });

  it('adds a supplier and stays on the page', async () => {
    const post = vi.fn(() => ok({ id: 'v1', name: 'Paz', registrationNo: null, phone: null, email: null, lastCategoryId: null, version: 1 }, 201));
    const open = { ...OWNER, access: { ...OWNER.access, bills: 'read-write' as const } };
    const { user, router } = portal(`/p/${ORG_A}/owed`, { features: ['bills'], open, routes: { 'POST /v1/vendors': post } });
    await pick(user, 'Supplier');
    await user.type(await screen.findByLabelText('Supplier'), 'Paz');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(locationOf(router)).not.toContain('create'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/owed`);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('quick_entry_completed', { item: 'supplier', outcome: 'saved', entry_point: 'plus' }));
  });

  it('keeps what was typed while Help is open over it', async () => {
    const { user, router } = portal(`/p/${ORG_A}/owed`);
    await pick(user, 'Customer');
    const form = await screen.findByRole('dialog');
    await user.type(within(form).getAllByRole('textbox')[0]!, 'Dana Khoury');
    await user.click(within(form).getByRole('button', { name: /Help/ }));
    await waitFor(() => expect(locationOf(router)).toContain('help='));
    expect(locationOf(router)).toContain('create=customer');
    const dialogs = await screen.findAllByRole('dialog');
    await user.click(within(dialogs[dialogs.length - 1]!).getAllByRole('button', { name: /Close|Done/ })[0]!);
    await waitFor(() => expect(locationOf(router)).not.toContain('help='));
    expect(screen.getByDisplayValue('Dana Khoury')).toBeInTheDocument();
  });

  it('opens nothing for an entry the person cannot use', async () => {
    portal(`/p/${ORG_A}/expenses?create=customer`, { open: profile({ role: 'SUBMITTER' }) });
    await screen.findByRole('navigation', { name: 'Sections' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('on Reports of every business, which is outside any profile', () => {
  it('Invoice or receipt opens its form (it did nothing)', async () => {
    const { user, router } = portal('/reports');
    await pick(user, 'Invoice or receipt');
    expect(await screen.findByRole('dialog', { name: 'Issue a document' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/reports');
  });

  it('From another program opens the upload with a profile under it (Review crashed)', async () => {
    const { user } = portal('/reports');
    await pick(user, 'From another program');
    expect(await screen.findByTestId('invoice-drop')).toBeInTheDocument();
  });
});

describe('the invoicing setup, from the issue form', () => {
  it('opens over the form and closing it is back in the form', async () => {
    const blocked: IssuingSetup = { ...READY, canIssue: false, missing: ['NUMBERING'], steps: { ...READY.steps, numbering: 'todo' } };
    const { user, router } = portal(`/p/${ORG_A}/owed`, { routes: { 'GET /v1/issuing/setup': () => ok(blocked) } });
    await pick(user, 'Invoice or receipt');
    await user.click(await within(await screen.findByTestId('issue-blocked')).findByRole('button'));
    const setup = await screen.findByRole('dialog', { name: 'Invoicing' });
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/owed`);
    await user.click(within(setup).getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Invoicing' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Issue a document' })).toBeInTheDocument();
  });
});
