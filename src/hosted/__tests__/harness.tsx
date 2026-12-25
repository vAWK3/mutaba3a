import { vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createPortalQueryClient } from '../queryClient';
import { createMemoryHistory } from '@tanstack/react-router';
import { PortalProviders } from '../HostedApp';
import { createPortalRouter } from '../router';
import type { HostedProfile, Me } from '../api/client';

/**
 * Drives the real portal: the real router on a memory history, the real query
 * client, and a `fetch` stub keyed by `"METHOD /path"`. Every route a test does
 * not name answers like an empty profile, so a test only states what matters.
 */

export interface StubRequest {
  method: string;
  url: URL;
  headers: Headers;
  body: unknown;
}
export type Handler = (request: StubRequest) => Response | Promise<Response>;

export function ok(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

export function fail(status: number, code: string, details?: unknown, headers: Record<string, string> = {}): Response {
  return ok({ error: { code, message: code, details: details ?? null, requestId: 'req-test' } }, status, headers);
}

export const never = () => new Promise<Response>(() => {});

export const ORG_A = '11111111-1111-4111-8111-111111111111';
export const ORG_B = '22222222-2222-4222-8222-222222222222';

/** MUT-712: what /v1/me publishes on a Malafat firm for a Partner (Owed on a matter and Received). */
export const partnerMoney = {
  access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' },
  income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: true },
} as const;
/** MUT-712: for a Bookkeeper (Received only). */
export const bookkeeperMoney = {
  access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' },
  income: { received: true, owed: false, customer: 'linked-or-none', owedNeedsMatter: true },
} as const;

export function profile(overrides: Partial<HostedProfile> = {}): HostedProfile {
  return {
    id: ORG_A,
    name: 'Haddad & Partners',
    source: 'hosted',
    defaultCurrency: 'ILS',
    timezone: 'Asia/Jerusalem',
    writerOfRecord: 'MALAFAT',
    // What /v1/me publishes for a Submitter on a Malafat firm (MUT-712): expenses only. Partner and Bookkeeper shapes
    // are `partnerMoney` and `bookkeeperMoney` below.
    access: { payments: 'read', expenses: 'read-write', capture: 'read' },
    income: { received: false, owed: false, customer: 'linked-or-none', owedNeedsMatter: true },
    isPersonalDefault: false,
    // MUT-182: a firm — nobody's own profile, untyped.
    owned: false,
    type: null,
    version: 1,
    // MUT-300, MUT-960: no team, no role, nothing requested (`firm` repeats `team` until it is removed).
    firm: false,
    team: false,
    managedInMalafat: false,
    moneyInMtb3a: false,
    role: null,
    firmRequestedAt: null,
    // MUT-373: a profile you don't own lists no owners.
    owners: null,
    // MUT-1098: no owner invites on a profile you don't own (and while OWNER_INVITES is off).
    ownerInvites: null,
    ownerLimit: 3,
    firmRequestedBy: null,
    // MUT-358/361: no billing in a test unless it says so (the signed-out shape; the lapse gate off).
    billing: null,
    // MUT-788: when the profile was created (the Get started card's 14-day window); a test sets its own.
    createdAt: '2026-10-01T09:00:00.000Z',
    address: null,
    // MUT-1296: issues its invoices here unless a test says otherwise.
    issuesInvoicesElsewhere: false,
    ...overrides,
    // MUT-960: books-grade fields follow the type, as the server says: everything but a personal profile is a business.
    business: overrides.business ?? (!overrides.isPersonalDefault && overrides.type !== 'PERSONAL'),
  };
}

export function me(profiles: HostedProfile[] = [profile()], locale: 'en' | 'ar' = 'en'): Me {
  return {
    user: {
      id: '99999999-9999-4999-8999-999999999999',
      email: 'nour@firm.ps',
      displayName: 'Nour Haddad',
      locale,
      malafatSuggestions: { off: false, dismissed: [] },
      // MUT-596: a person with their own password unless a test says Sign in with Malafat made the account.
      ownSignIn: true,
      ownPassword: true,
      // MUT-418: a test person has answered the first-run trial step unless a test says otherwise.
      trialPrompt: { welcomedAt: '2026-10-01T09:00:00.000Z', welcomeAnswer: 'skipped', bannerSnoozedUntil: null },
      // MUT-370: no passkey suggestion unless a test asks for one.
      passkeyPrompt: null,
      status: 'ACTIVE',
      // MUT-333: not closing unless a test says so.
      closure: null,
      // MUT-433: no operator-granted features unless a test says so.
      features: [] as string[],
      // MUT-787: neither role unless a test says so.
      roles: { business: false, accountant: false },
    },
    profiles,
    limits: { ownedProfiles: profiles.filter((p) => p.owned).length, maxOwnedProfiles: 6 },
    // MUT-324: a signed-in test person has accepted the current terms unless a test says otherwise.
    terms: { version: '2026-10-19', accepted: true },
    // MUT-361: the lapse gate isn't enforced unless a test says so.
    billingStanding: null,
  };
}

const EMPTY_PAGE = { items: [], nextCursor: null };

export function emptyProfileRoutes(): Record<string, Handler> {
  return {
    'GET /v1/summaries/organization': () => ok({ asOf: '2026-10-11', currencies: [] }),
    'GET /v1/customers': () => ok(EMPTY_PAGE),
    // MUT-774: the clients list's balance column.
    'GET /v1/customer-balances': () => ok({ asOf: '2026-10-11', balances: [] }),
    'GET /v1/projects': () => ok(EMPTY_PAGE),
    'GET /v1/receivables': () => ok(EMPTY_PAGE),
    'GET /v1/payments': () => ok(EMPTY_PAGE),
    'GET /v1/attachments': () => ok(EMPTY_PAGE),
  };
}

export function stubApi(routes: Record<string, Handler>) {
  const calls: StubRequest[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://portal.test');
    const method = (init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    const request = { method, url, headers: new Headers(init.headers), body };
    calls.push(request);
    const handler = routes[`${method} ${url.pathname}`];
    if (!handler) return fail(404, 'NOT_FOUND');
    return handler(request);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls, count: (key: string) => calls.filter((c) => `${c.method} ${c.url.pathname}` === key).length };
}

export function renderPortal(path: string) {
  // The portal's own client (MUT-361: a lapse refusal re-reads /v1/me), without retries.
  const queryClient = createPortalQueryClient({ queries: { retry: false }, mutations: { retry: false } });
  const history = createMemoryHistory({ initialEntries: [path] });
  const router = createPortalRouter(queryClient, history);
  const user = userEvent.setup();
  const utils = render(<PortalProviders queryClient={queryClient} router={router} />);
  return { ...utils, router, queryClient, history, user };
}

/** Current path + search, as the router sees it. */
export function locationOf(router: ReturnType<typeof createPortalRouter>): string {
  return router.state.location.href;
}

/**
 * MUT-426, MUT-1577: the island opens Settings (the list, Sign-in & security beside it); a group is one link away. Already on
 * Settings, it only picks the group: a second press on the island would leave the page. `app` is the list itself.
 */
export type SettingsPart = 'account' | 'security' | 'plan' | 'notifications' | 'privacy' | 'ways' | 'about' | 'app' | 'help';
export async function openYou(user: ReturnType<typeof renderPortal>['user'], part: SettingsPart = 'account') {
  const island = await screen.findByRole('link', { name: /^Settings/ });
  if (island.getAttribute('aria-current') !== 'page') await user.click(island);
  const list = await screen.findByRole('navigation', { name: 'Settings' });
  const label = { account: 'Sign-in & security', security: 'Sign-in & security', plan: 'Plan', notifications: 'Notifications', privacy: 'Privacy & data', ways: 'Ways to log', about: 'About MTB3A', app: null, help: 'Help' }[part];
  // MUT-2620: Plan is a button that opens the subscription; the other groups are links to their page.
  if (label) await user.click(within(list).getByRole(part === 'plan' ? 'button' : 'link', { name: new RegExp(`^${label.replace(/[&]/g, '\\$&')}`) }));
}

/** MUT-1389: the profile chip's sheet (switch profile, This profile, New and Manage profiles). */
export async function openProfileSheet(user: ReturnType<typeof renderPortal>['user']) {
  const chip = await screen.findByRole('button', { name: /^Profile:/ });
  if (chip.getAttribute('aria-expanded') !== 'true') await user.click(chip);
  await screen.findByRole('dialog', { name: 'Profiles' });
}

/** 8523c99f: Sign out and Close my account are on Account's second screen, one row away. */
export async function openYouEnd(user: ReturnType<typeof renderPortal>['user']) {
  await openYou(user, 'app');
  await user.click(await screen.findByRole('link', { name: /^Sign out or close account/ }));
  await screen.findByRole('button', { name: /^Sign out$/ });
}

/** MUT-1657: a profile's settings are a page, not a drawer; its root stands where the dialog stood in older suites. */
export const findProfilePage = (): Promise<HTMLElement> => screen.findByTestId('profile-page');

/** MUT-1661: Reports is the first row of the ✦ More menu; this opens the menu and returns that row. */
export async function reportsRow(user: ReturnType<typeof import('@testing-library/user-event').default.setup>): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'Special features' }));
  return within(await screen.findByRole('menu', { name: 'Special features' })).getByRole('menuitem', { name: 'Reports' });
}
