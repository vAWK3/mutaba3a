import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { BusinessSummary, HostedProfile, Me } from '../../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { resetCameFrom } from '../../../shell/nav/cameFrom';

/**
 * MUT-2617 (alternative A): what each role sees on the Business page, what each card says, the merged pages' old
 * addresses, and Conversation in the top bar. Driven through the real router.
 */

const NAV = ['portal_nav', 'payroll', 'accountant_access', 'accountant_threads'];
const EMPTY = ok({ items: [], nextCursor: null });
const NOTHING: BusinessSummary = { team: null, accountant: null, employees: null, details: null, papers: null, accounts: null, categories: null, priceList: null };
const FULL: BusinessSummary = {
  team: { people: 4, invited: 1, names: ['Hala Sader', 'Adam Keeps', 'Lina Sends'] },
  accountant: { names: [], invited: 0 },
  employees: { active: 6 },
  details: { taxNumber: '510000042' },
  papers: { count: 5, withholdingDaysLeft: 12 },
  accounts: { banks: 2, cards: 1 },
  categories: { count: 18 },
  priceList: null,
};

const base = { id: ORG_A, name: 'Rimal Studio', type: 'BUSINESS' as const, writerOfRecord: null };
const studio = profile({ ...base, owned: true });
const malafat = profile({ ...base, owned: true, type: null, business: true, role: 'OWNER', team: true, managedInMalafat: true, writerOfRecord: 'MALAFAT' } as Partial<HostedProfile>);
const bookkeeper = profile({ ...base, owned: false, role: 'BOOKKEEPER', team: true });
const submitter = profile({ ...base, owned: false, role: 'SUBMITTER', team: true });

beforeEach(() => {
  resetCameFrom();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function person(profiles: HostedProfile[], extra: Partial<Me> = {}): Me {
  // `clients` present: the server has accountant access on
  const body = { ...me(profiles), clients: [], ...extra } as Me;
  body.user.features = NAV;
  return body;
}
function portal(path: string, body: Me = person([studio]), routes: Record<string, Handler> = {}) {
  const fetchMock = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(body),
    'GET /v1/expenses': () => EMPTY.clone(),
    'GET /v1/expense-groups': () => EMPTY.clone(),
    'GET /v1/waiting': () => ok({ status: 'ok', failed: [], total: 0, groups: [], generatedAt: '2026-12-26T08:00:00.000Z' }),
    'GET /v1/business-summary': () => ok(FULL),
    'GET /v1/members': () => ok({ items: [], managedInMalafat: false }),
    ...routes,
  });
  return { fetchMock, ...renderPortal(path) };
}
const page = () => screen.findByTestId('business-page');
const cardsOf = (el: HTMLElement) => [...el.querySelectorAll('[data-card]')].map((card) => card.getAttribute('data-card'));
const card = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-card="${id}"]`)!;

describe('the bill (MUT-2706)', () => {
  it('links the business the page is about, in the same tab', async () => {
    portal(`/p/${ORG_A}/business`, person([profile({ ...base, owned: true, barmajiyatBill: true })]));
    const el = await page();
    const bill = within(el).getByRole('link', { name: /Barmajiyat bill/ });
    expect(bill).toHaveAttribute('href', `https://business.brmajiyat.com/?business=${ORG_A}&section=subscription&from=mtb3a`);
    expect(bill).not.toHaveAttribute('target');
  });

  it('is not there where the server does not mark the business', async () => {
    portal(`/p/${ORG_A}/business`);
    const el = await page();
    expect(within(el).queryByRole('link', { name: /Barmajiyat bill/ })).toBeNull();
  });

  it.each([
    ['ar', 'فاتورة Barmajiyat'],
    ['he', 'החשבון ב-Barmajiyat'],
  ])('is named in %s', async (language, name) => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
    vi.stubEnv('VITE_HEBREW_UI', 'true');
    const body = person([profile({ ...base, owned: true, barmajiyatBill: true })]);
    portal(`/p/${ORG_A}/business`, body);
    const el = await page();
    await waitFor(() => expect(card(el, 'bill')).toHaveTextContent(name));
  });
});

describe('the shared page (MUT-2507)', () => {
  it('opens from the top for a person with a Barmajiyat account', async () => {
    const body = person([profile({ ...base, owned: true })]);
    portal(`/p/${ORG_A}/business`, { ...body, user: { ...body.user, identity: { passkeys: 1, passkeyDoor: true } } });
    expect(within(await page()).getByRole('link', { name: 'Barmajiyat business page' })).toHaveAttribute('href', `https://business.brmajiyat.com/?business=${ORG_A}&section=business&from=mtb3a`);
  });
  it('is not there without one', async () => {
    portal(`/p/${ORG_A}/business`);
    expect(within(await page()).queryByRole('link', { name: 'Barmajiyat business page' })).toBeNull();
  });
});

describe('what each role sees', () => {
  it('an owner: four groups in order, each card with its state', async () => {
    portal(`/p/${ORG_A}/business`);
    const el = await page();
    await within(el).findByText('4 people · 1 invited');
    expect(within(el).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Business', 'People', 'Money', 'Data'].filter((n) => n !== 'Data' || cardsOf(el).includes('import')));
    expect(cardsOf(el)).toEqual(['details', 'team', 'accountant', 'employees', 'accounts', 'categories']);
    expect(card(el, 'accountant')).toHaveTextContent('No accountant yet');
    expect(card(el, 'employees')).toHaveTextContent('6 on payroll');
    expect(card(el, 'details')).toHaveTextContent('510000042 · ILS');
    expect(card(el, 'accounts')).toHaveTextContent('2 accounts, 1 card');
    expect(card(el, 'categories')).toHaveTextContent('18 categories');
    expect(card(el, 'team').querySelectorAll('.hp-avatar')).toHaveLength(3);
  });

  it('a co-owner sees what the owner sees', async () => {
    const coOwned = profile({ ...base, owned: true, owners: [{ userId: 'u0', displayName: 'Hala', creator: true }, { userId: 'u1', displayName: 'Nur', creator: false }] } as Partial<HostedProfile>);
    portal(`/p/${ORG_A}/business`, person([coOwned]));
    expect(cardsOf(await page())).toEqual(['details', 'team', 'accountant', 'employees', 'accounts', 'categories']);
  });

  it('a bookkeeper: the team, and no owner’s card', async () => {
    portal(`/p/${ORG_A}/business`, person([bookkeeper]), { 'GET /v1/business-summary': () => ok({ ...NOTHING, team: { people: 3, invited: 0, names: [] } }) });
    const el = await page();
    await within(el).findByText('3 people');
    for (const id of ['accountant', 'accounts', 'categories', 'import']) expect(cardsOf(el)).not.toContain(id);
    expect(cardsOf(el)).toContain('team');
  });

  it('a submitter has no Business page', async () => {
    const { router } = portal(`/p/${ORG_A}/business`, person([submitter]));
    await waitFor(() => expect(locationOf(router)).not.toContain('/business'));
    expect(screen.queryByTestId('business-page')).toBeNull();
  });

  it('an accountant has no Business page for a client', async () => {
    const own = profile({ id: ORG_B, owned: true, isPersonalDefault: true, type: 'PERSONAL', writerOfRecord: null });
    const { fetchMock } = portal(`/p/${ORG_A}/business`, person([own]));
    await screen.findByText(/isn't available|Rimal|MTB3A/, {}, { timeout: 3000 }).catch(() => undefined);
    await waitFor(() => expect(fetchMock.fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId('business-page')).toBeNull();
    expect(fetchMock.calls.some((c) => c.url.pathname === '/v1/business-summary')).toBe(false);
  });

  it('a Malafat firm’s partner: connected, and the team is managed in Malafat', async () => {
    portal(`/p/${ORG_A}/business`, person([malafat]), { 'GET /v1/business-summary': () => ok({ ...NOTHING, team: { people: 4, invited: 0, names: [] } }) });
    const el = await page();
    expect(within(el).getByText('Connected to Malafat')).toBeInTheDocument();
    expect(await within(el).findByText('4 people · Managed in Malafat')).toBeInTheDocument();
  });

  it('leaves a state out when the summary fails, and the cards still open', async () => {
    portal(`/p/${ORG_A}/business`, person([studio]), { 'GET /v1/business-summary': () => fail(500, 'INTERNAL') });
    const el = await page();
    await waitFor(() => expect(el.querySelector('.hp-room-wait')).toBeNull());
    expect(card(el, 'team')).toHaveAttribute('href', `/p/${ORG_A}/firm`);
    expect(card(el, 'team').querySelector('small')).toBeNull();
  });

  it('warns about a withholding certificate about to lapse', async () => {
    const body = person([studio]);
    body.user.features = [...NAV, 'business_papers'];
    portal(`/p/${ORG_A}/business`, body);
    const line = await within(await page()).findByText('Withholding certificate expires in 12 days');
    expect(line).toHaveAttribute('data-tone', 'need');
  });
});

describe('the panels’ one movement', () => {
  it('rises on the first visit only', async () => {
    const first = portal(`/p/${ORG_A}/business`);
    expect((await page()).querySelector('.hp-rooms')).toHaveClass('hp-rooms--rise');
    first.unmount();
    portal(`/p/${ORG_A}/business`);
    expect((await page()).querySelector('.hp-rooms')).not.toHaveClass('hp-rooms--rise');
  });
});

describe('the old addresses', () => {
  it('Business details opens Details, keeping its search', async () => {
    const { router } = portal(`/p/${ORG_A}/profiles/${ORG_A}/business?entry=business`);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/profiles/${ORG_A}/details?entry=business`));
  });

  it.each(['owners', 'members'])('%s opens the Team page', async (old) => {
    const { router } = portal(`/p/${ORG_A}/profiles/${ORG_A}/${old}`);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/firm`));
  });
});

describe('the Team page', () => {
  it('admits an owner with no team, and shows the owners, once, with no tabs', async () => {
    const { router } = portal(`/p/${ORG_A}/firm`, person([studio]), { 'GET /v1/members': () => ok({ items: [{ userId: 'user-1', name: 'Hala Sader', role: 'OWNER', you: true }], managedInMalafat: false }) });
    expect(await screen.findByRole('heading', { name: 'Owners' })).toBeInTheDocument();
    expect(screen.queryByTestId('member-row')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Month close' })).toBeNull();
    expect(locationOf(router)).toBe(`/p/${ORG_A}/firm`);
  });

  it('turns a submitter away', async () => {
    const { router } = portal(`/p/${ORG_A}/firm`, person([submitter]));
    await waitFor(() => expect(locationOf(router)).not.toContain('/firm'));
  });
});

const threads = (body: object) => ({ [`GET /v1/threads`]: () => ok({ threads: [], nextCursor: null, startable: [], ...body }) });
const oneStartable = threads({ startable: [{ grantId: 'g1', accountantUserId: 'a1', displayName: 'Sami' }] });
const talkButton = () => screen.findByRole('button', { name: /^Conversation/ });

describe('Conversation in the top bar', () => {
  it('is there for an owner who has one, says unread, and the chip says nothing twice', async () => {
    portal(`/p/${ORG_A}/business`, person([studio], { accountantUnread: [{ profileId: ORG_A, count: 1 }] } as Partial<Me>), oneStartable);
    expect(await talkButton()).toHaveAccessibleName('Conversation, Unread');
    expect(screen.queryByTestId('chip-unread-dot')).toBeNull();
  });

  it('is not there with nobody to talk to', async () => {
    portal(`/p/${ORG_A}/business`, person([studio]), threads({}));
    await page();
    expect(screen.queryByRole('button', { name: /^Conversation/ })).toBeNull();
  });

  it('is not there for a bookkeeper', async () => {
    portal(`/p/${ORG_A}/business`, person([bookkeeper]), oneStartable);
    await page();
    expect(screen.queryByRole('button', { name: /^Conversation/ })).toBeNull();
  });

  it('opens the conversation over the page it is on', async () => {
    const { user, router } = portal(`/p/${ORG_A}/business`, person([studio]), threads({ threads: [{ id: 't1', accountantUserId: 'a1', displayName: 'Sami', lastMessage: null, unread: 0 }] }));
    await user.click(await talkButton());
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/business?thread=t1`));
  });

  it('on Reports across businesses is the one with the unread message, and nothing without one', async () => {
    portal('/reports', person([studio], { accountantUnread: [{ profileId: ORG_A, count: 2 }] } as Partial<Me>), oneStartable);
    expect(await talkButton()).toHaveAccessibleName('Conversation, Unread');
  });

  it('is not on Reports with nothing unread', async () => {
    const { fetchMock } = portal('/reports', person([studio]), oneStartable);
    await screen.findByRole('navigation', { name: 'Sections' });
    expect(screen.queryByRole('button', { name: /^Conversation/ })).toBeNull();
    expect(fetchMock.calls.some((c) => c.url.pathname === '/v1/threads')).toBe(false);
  });

  it('is no longer a row on the page', async () => {
    portal(`/p/${ORG_A}/business`, person([studio]), oneStartable);
    await talkButton();
    expect(within(await page()).queryByRole('button', { name: 'Conversation' })).toBeNull();
  });
});
