import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { EntitlementGrant, Me, OperatorAccount } from '../../../api/client';
import { fail, locationOf, me, never, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { operatorAccountKey } from '../../../data/operatorQueries';

/**
 * MUT-461: the operator's Accounts tab and account page (design 17A, 3A, 4A, 5A, 12A). The server is stubbed; the
 * passkey sheet is the browser's, so @simplewebauthn/browser is replaced. Addresses inside sentences are isolated
 * (FSI … PDI), so text is matched with the isolates removed.
 */
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn() }));
vi.mock('@simplewebauthn/browser', async (importOriginal) => {
  const real = await importOriginal<typeof import('@simplewebauthn/browser')>();
  return { ...real, startAuthentication: browser.startAuthentication, browserSupportsWebAuthn: () => true, browserSupportsWebAuthnAutofill: async () => false };
});

const NOW = new Date('2026-10-27T12:00:00.000Z');
const FRESH = '2026-10-27T12:08:00.000Z';
const STALE = '2026-10-27T11:50:00.000Z';
const CHALLENGE = { challengeId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', publicKey: { challenge: 'abc', rpId: 'localhost', allowCredentials: [] } };
const ASSERTION = { id: 'cred', rawId: 'cred', type: 'public-key', response: { clientDataJSON: 'e30', authenticatorData: 'e30', signature: 'e30', userHandle: 'dQ' }, clientExtensionResults: {} };
const SARA = '33333333-aaaa-4aaa-8aaa-333333333333';
const LINK = 'http://localhost/setup#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const operator = (locale: 'en' | 'ar' = 'en'): Me => {
  const account = me([profile()], locale);
  return { ...account, user: { ...account.user, operator: true } };
};
const OPERATOR_ID = operator().user.id;

/** MUT-2621: one row of the account view's `featureStates`. */
function state(feature: string, why: string, extra: Record<string, unknown> = {}) {
  return { feature, on: why === 'them' || why === 'everyone', why, everyone: why === 'everyone', since: null, reason: null, ...extra };
}

const account = (overrides: Partial<OperatorAccount> = {}): OperatorAccount => ({
  id: SARA,
  email: 'sara@studio.example',
  displayName: 'Sara Khalil',
  locale: 'en',
  status: 'ACTIVE',
  passwordChangedAt: '2026-10-01T09:00:00.000Z',
  lastSignInAt: '2026-10-27T09:00:00.000Z',
  createdAt: '2026-10-01T09:00:00.000Z',
  closing: false,
  operator: false,
  operatorSince: null,
  passkeyCount: 1,
  passkeyLastUsedAt: null,
  features: [],
  activeSessionCount: 2,
  agentGrantCount: 1,
  availableFeatures: ['agent_access'],
  featureStates: [state('agent_access', 'not_given')],
  signupDomain: null,
  planHistory: [],
  profiles: [
    {
      id: '44444444-aaaa-4aaa-8aaa-444444444444',
      name: 'Sara’s books',
      role: 'OWNER',
      personal: true,
      owned: true,
      billing: { state: 'ACTIVE', source: 'TRIAL', tier: 'FREELANCER', until: '2026-11-10T09:00:00.000Z' },
    },
  ],
  ...overrides,
});

const NEW_GRANT = '55555555-aaaa-4aaa-8aaa-555555555555';
const grantOf = (overrides: Partial<EntitlementGrant> = {}): EntitlementGrant => ({
  id: '66666666-aaaa-4aaa-8aaa-666666666666',
  userId: SARA,
  organizationId: null,
  tier: 'FREELANCER',
  reason: 'Pilot comp',
  expiresAt: '2026-11-26T21:59:59.999Z',
  grantedBy: 'admin',
  createdAt: '2026-10-20T09:00:00.000Z',
  revokedAt: null,
  cohort: null,
  referredByUserId: null,
  ...overrides,
});

const plain = (text: string | null | undefined) => (text ?? '').replace(/[⁨⁩]/g, '');
const sentence = (expected: string) => (_: string, element: Element | null) => element?.tagName === 'P' && plain(element.textContent) === expected;
/** The info toast's live region says it (the toast text is one string with the address isolated). */
const toasted = async (expected: string) => waitFor(() => expect(plain(screen.getByTestId('toast-live').textContent)).toContain(expected));

function portal({
  me: who = operator(),
  view = account(),
  stepUpUntil = FRESH as string | null,
  grants = [] as EntitlementGrant[],
  extra = {} as Record<string, Handler>,
  path = `/operator/accounts/${SARA}`,
} = {}) {
  let current = view;
  let currentGrants = grants;
  const api = stubApi({
    'GET /v1/me': () => ok(who),
    'GET /v1/operator/signup-reviews': () => ok({ data: [], nextCursor: null, stepUpUntil }),
    // MUT-527: the list (the exact-email search is gone from the portal).
    'GET /v1/operator/accounts': (request) => {
      const q = (request.url.searchParams.get('q') ?? '').toLowerCase();
      const row = { id: current.id, email: current.email, displayName: current.displayName, status: current.status, operator: current.operator, lastSignInAt: current.lastSignInAt, features: current.features };
      return ok({ data: !q || current.email.includes(q) || current.displayName.toLowerCase().includes(q) ? [row] : [], nextCursor: null, stepUpUntil });
    },
    [`GET /v1/operator/accounts/${current.id}`]: () => ok({ account: current, stepUpUntil }),
    [`POST /v1/operator/accounts/${current.id}/disable`]: () => {
      current = { ...current, status: 'DISABLED', activeSessionCount: 0, agentGrantCount: 0 };
      return ok({ user: { ...current }, sessionsRevoked: 2, agentGrantsRevoked: 1 });
    },
    [`POST /v1/operator/accounts/${current.id}/enable`]: () => {
      current = { ...current, status: 'ACTIVE' };
      return ok({ user: { ...current }, sessionsRevoked: 0, agentGrantsRevoked: 0 });
    },
    [`POST /v1/operator/accounts/${current.id}/sessions/revoke`]: () => {
      current = { ...current, activeSessionCount: 0, agentGrantCount: 0 };
      return ok({ revoked: 2, agentGrantsRevoked: 1 });
    },
    [`POST /v1/operator/accounts/${current.id}/setup-link`]: (request) =>
      ok({ user: { ...current }, lock: (request.body as { lock: boolean }).lock, setupLink: { url: LINK, expiresAt: '2026-10-28T12:00:00.000Z', purpose: 'RESET' } }),
    // MUT-462: the account's grants and flags.
    [`GET /v1/operator/accounts/${current.id}/billing-grants`]: () => ok({ grants: currentGrants, stepUpUntil }),
    [`POST /v1/operator/accounts/${current.id}/billing-grants`]: (request) => {
      const body = request.body as { tier: EntitlementGrant['tier']; reason: string; expiresAt?: string };
      const created = grantOf({ id: NEW_GRANT, tier: body.tier, reason: body.reason, expiresAt: body.expiresAt ?? null, grantedBy: `operator:${OPERATOR_ID}` });
      currentGrants = [created, ...currentGrants];
      return ok(created, 201);
    },
    ...Object.fromEntries(
      grants.map((g) => [
        `DELETE /v1/operator/accounts/${current.id}/billing-grants/${g.id}`,
        () => {
          currentGrants = currentGrants.map((x) => (x.id === g.id ? { ...x, revokedAt: NOW.toISOString() } : x));
          return ok({ grant: currentGrants.find((x) => x.id === g.id), revoked: true });
        },
      ]),
    ),
    [`PUT /v1/operator/accounts/${current.id}/features/agent_access/state`]: () => {
      const on = !current.features.includes('agent_access');
      current = { ...current, features: on ? ['agent_access'] : [], featureStates: [state('agent_access', on ? 'them' : 'not_given')] };
      return ok({ feature: 'agent_access', on, changed: true });
    },
    'POST /v1/operator/step-up/options': () => ok(CHALLENGE),
    'POST /v1/operator/step-up': () => ok({ stepUpUntil: FRESH }),
    ...extra,
  });
  return { ...renderPortal(path), api };
}

const access = async () => within(await screen.findByRole('region', { name: 'Access' }));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('__PASSKEY_RP_ID__', 'localhost');
  browser.startAuthentication.mockReset().mockResolvedValue(ASSERTION);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the Accounts tab (design 17A, 3A; MUT-527 the list)', () => {
  it('opens on the list, and a row opens the account', async () => {
    const { user, router } = portal({ path: '/operator/accounts' });
    expect(await screen.findByRole('link', { name: 'Accounts' })).toHaveAttribute('aria-current', 'page');
    const found = await screen.findByRole('list', { name: 'Accounts' });
    expect(within(found).getByText('Active')).toHaveClass('badge-success');
    await user.click(within(found).getByRole('link', { name: /sara@studio\.example/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`/operator/accounts/${SARA}`));
    expect(await screen.findByRole('heading', { level: 2, name: 'sara@studio.example' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Accounts' })).toHaveAttribute('aria-current', 'page');
  });

  it('an old ?email= link lands on the list filtered by that address', async () => {
    const { api } = portal({ path: '/operator/accounts?email=nobody%40studio.example' });
    expect(await screen.findByRole('heading', { name: 'No account matches “nobody@studio.example”' })).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname === '/v1/operator/accounts' && c.url.searchParams.get('q') === 'nobody@studio.example')).toBe(true);
  });

  it('a non-operator gets the not-found answer (Home), and the server is never asked', async () => {
    const { router, api } = portal({ me: me([profile()]), path: '/operator/accounts?q=sara' });
    await waitFor(() => expect(locationOf(router)).toMatch(/^\/p\/[0-9a-f-]{36}/));
    expect(api.count('GET /v1/operator/accounts')).toBe(0);
  });
});

describe('the account page (design 5A, 4A)', () => {
  it('shows who, how they stand, the Access rows with what each ends, and each profile with its billing', async () => {
    portal();
    expect(await screen.findByRole('heading', { level: 2, name: 'sara@studio.example' })).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('Active')).toHaveClass('badge-success');
    expect(screen.getByText(/Last signed in 3 hours ago · Has a passkey/)).toBeInTheDocument();
    const rows = await access();
    expect(rows.getByRole('button', { name: /Sign out everywhere/ })).toHaveTextContent('2 devices');
    expect(rows.getByRole('button', { name: /Disable account/ })).toHaveTextContent('Signs out 2 devices, disconnects 1 connected app');
    expect(rows.getByRole('button', { name: /Send reset link/ })).toBeInTheDocument();
    expect(rows.queryByRole('button', { name: /Enable account/ })).toBeNull();
    const profiles = within(screen.getByRole('region', { name: 'Profiles' }));
    expect(profiles.getByText('Sara’s books')).toBeInTheDocument();
    expect(profiles.getByText(/Owner · Trial · Active until Nov 10, 2026/)).toBeInTheDocument();
    expect(profiles.getByText('Personal')).toBeInTheDocument();
  });

  it('MUT-734 (AC12): Plan history lists each change: from → to, the day, the kind, its state and an upgrade’s charge', async () => {
    portal({
      view: account({
        planHistory: [
          { id: 'aaaaaaaa-0000-4000-8000-000000000001', kind: 'DOWNGRADE', state: 'SCHEDULED', fromPlan: 'BUSINESS', toPlan: 'SOLO', effectiveAt: '2026-12-01T00:00:00.000Z', amountMinor: null, currency: null, createdAt: '2026-10-26T09:00:00.000Z' },
          { id: 'aaaaaaaa-0000-4000-8000-000000000002', kind: 'UPGRADE', state: 'APPLIED', fromPlan: 'SOLO', toPlan: 'BUSINESS', effectiveAt: '2026-10-20T09:00:00.000Z', amountMinor: 3140, currency: 'ILS', createdAt: '2026-10-20T09:00:00.000Z' },
        ],
      }),
    });
    const history = within(await screen.findByRole('region', { name: 'Plan history' }));
    const rows = history.getAllByTestId('plan-history-row');
    expect(rows[0]).toHaveTextContent('Business → Solo');
    expect(rows[0]).toHaveTextContent(/Downgrade · on Dec 1, 2026/);
    expect(rows[0]).toHaveTextContent('Scheduled');
    expect(rows[1]).toHaveTextContent('Solo → Business');
    expect(rows[1]).toHaveTextContent('₪31.40');
    expect(rows[1]).toHaveTextContent('Applied');
  });

  it('a disabled account says so and offers only Enable', async () => {
    portal({ view: account({ status: 'DISABLED' }) });
    expect(await screen.findByText(/This account is disabled/)).toBeInTheDocument();
    const rows = await access();
    expect(rows.getAllByRole('button').map((b) => b.querySelector('.hp-you-row-label')?.textContent)).toEqual(['Enable account']);
  });

  it('a signup waiting for review points to Signups and offers no status change', async () => {
    portal({ view: account({ status: 'PENDING_REVIEW', lastSignInAt: null, passkeyCount: 0 }) });
    expect(await screen.findByRole('link', { name: 'Review it in Signups' })).toHaveAttribute('href', '/operator/signups');
    expect(screen.getByText(/Never signed in · No passkey/)).toBeInTheDocument();
    expect((await access()).queryByRole('button', { name: /Disable account/ })).toBeNull();
  });

  it('a missing account shows its own not-found answer (ACCOUNT_NOT_FOUND), not "unreachable"', async () => {
    portal({ extra: { [`GET /v1/operator/accounts/${SARA}`]: () => fail(404, 'NOT_FOUND', { reason: 'ACCOUNT_NOT_FOUND' }) } });
    expect(await screen.findByRole('heading', { name: 'No such account' })).toBeInTheDocument();
  });

  it('shows a loading skeleton while the account loads', async () => {
    portal({ extra: { [`GET /v1/operator/accounts/${SARA}`]: never } });
    expect(await screen.findByLabelText('Loading')).toHaveAttribute('aria-busy', 'true');
  });

  it('the operator’s own account says once why Access is missing, and shows no Access rows (E10, MUT-527)', async () => {
    const { api } = portal({ view: account({ id: OPERATOR_ID, operator: true }), path: `/operator/accounts/${OPERATOR_ID}` });
    const note = await screen.findByText(/^This is your account\.$/);
    expect(within(note.closest('.hp-banner') as HTMLElement).getByRole('link', { name: 'Open Settings › Sign-in & security' })).toHaveAttribute('href', '/settings/security');
    expect(screen.getAllByText(/This is your account/)).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Access' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Disable account/ })).toBeNull();
    expect(api.count(`POST /v1/operator/accounts/${OPERATOR_ID}/disable`)).toBe(0);
    expect(screen.getByText('Operator', { selector: '.badge' })).toHaveClass('badge-accent');
  });

  it('the operator’s own feature switch works, through the step-up (the E10 amendment)', async () => {
    const own = account({ id: OPERATOR_ID, operator: true, availableFeatures: ['agent_access', 'accountant_access'], featureStates: [state('accountant_access', 'not_given')] });
    const { user, api } = portal({
      view: own,
      path: `/operator/accounts/${OPERATOR_ID}`,
      stepUpUntil: STALE,
      extra: { [`PUT /v1/operator/accounts/${OPERATOR_ID}/features/accountant_access/state`]: () => ok({ feature: 'accountant_access', on: true, changed: true }) },
    });
    const flag = (await features()).getByRole('switch', { name: /Accountant access/ });
    expect(flag).toHaveTextContent('They can invite an accountant and make share links.');
    expect(flag).not.toHaveAttribute('aria-disabled');
    await user.click(flag);
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Trying it');
    await user.click(screen.getByRole('button', { name: 'Turn on with passkey' }));
    await waitFor(() => expect(api.count(`PUT /v1/operator/accounts/${OPERATOR_ID}/features/accountant_access/state`)).toBe(1));
    expect(browser.startAuthentication).toHaveBeenCalledTimes(1);
    expect(api.count('POST /v1/operator/step-up')).toBe(1);
  });

  // MUT-1354 (epic MUT-1351, ADR-469): the operator's 90-day trial lift is one more named switch.
  it('shows the “Trial up to 90 days” switch with its own words', async () => {
    portal({ view: account({ featureStates: [state('agent_access', 'not_given'), state('trial_cap_90', 'not_given')] }) });
    expect(await screen.findByText('Trial up to 90 days')).toBeInTheDocument();
    expect(screen.getByText(/^Their accountant can extend the trial to 90 days\./)).toBeInTheDocument();
    expect(screen.queryByText('Trial cap 90')).not.toBeInTheDocument();
  });

  // MUT-585: a partner's acceptance of the partner terms, one line in the features section.
  it('a partner’s features show the partner terms line: accepted with the date, or not accepted', async () => {
    const partner = (terms: { version: string; acceptedAt: string; current: boolean } | null) => ({ referral: null, partner: { active: true, link: null, counts: { signedUp: 0, paying: 0, expired: 0, void: 0 }, terms } });
    const first = portal({
      view: account({ features: ['partner_program'], featureStates: [state('partner_program', 'them')] }),
      extra: { [`GET /v1/operator/accounts/${SARA}/partner`]: () => ok(partner({ version: '2026-12-02', acceptedAt: '2026-12-05T10:00:00.000Z', current: true })) },
    });
    expect(await screen.findByText(/Partner terms accepted/)).toBeInTheDocument();
    expect(first.api.count(`GET /v1/operator/accounts/${SARA}/partner`)).toBe(1);
  });

  it('a partner who has not accepted reads “not accepted”; an account without the flag asks nothing', async () => {
    const { api } = portal({
      view: account({ features: ['partner_program'], featureStates: [state('partner_program', 'them')] }),
      extra: { [`GET /v1/operator/accounts/${SARA}/partner`]: () => ok({ referral: null, partner: { active: true, link: null, counts: { signedUp: 0, paying: 0, expired: 0, void: 0 }, terms: null } }) },
    });
    expect(await screen.findByText('Partner terms not accepted')).toBeInTheDocument();
    expect(api.count(`GET /v1/operator/accounts/${SARA}/partner`)).toBe(1);
  });

  it('an account without the partner flag shows no partner line and asks nothing', async () => {
    const { api } = portal({ view: account() });
    await features();
    expect(screen.queryByText(/Partner terms/)).toBeNull();
    expect(api.count(`GET /v1/operator/accounts/${SARA}/partner`)).toBe(0);
  });

  it('reads Arabic by default, right to left, with the address left to right', async () => {
    localStorage.clear();
    portal({ me: operator('ar') });
    expect(await screen.findByRole('heading', { level: 1, name: 'المشغّل' })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('link', { name: 'الحسابات' })).toHaveAttribute('aria-current', 'page');
    const rows = within(await screen.findByRole('region', { name: 'الدخول' }));
    expect(rows.getByRole('button', { name: /تعطيل الحساب/ })).toHaveTextContent('جهازان');
    expect(screen.getByRole('heading', { level: 2, name: 'sara@studio.example' })).toHaveAttribute('dir', 'ltr');
  });
});

describe('acting on the account (AC1, design 4A, 11A)', () => {
  it('Disable confirms in its row with what it ends; Cancel and Escape put the row back, focused', async () => {
    const { user, api } = portal();
    await user.click((await access()).getByRole('button', { name: /Disable account/ }));
    expect(screen.getByText(sentence("sara@studio.example will be signed out on 2 devices, 1 connected app disconnected, and sign-in blocked."))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Disable' })).toHaveClass('btn-danger');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: /Disable account/ })).toHaveFocus());
    expect(api.count(`POST /v1/operator/accounts/${SARA}/disable`)).toBe(0);
  });

  it('a fresh step-up disables at once: the toast says how many devices, the page shows Disabled and Enable', async () => {
    const { user, api } = portal();
    await user.click((await access()).getByRole('button', { name: /Disable account/ }));
    await user.click(screen.getByRole('button', { name: 'Disable' }));
    await toasted('sara@studio.example disabled · signed out on 2 devices');
    expect(await screen.findByText(/This account is disabled/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /Enable account/ })).toHaveFocus());
    expect(api.count('POST /v1/operator/step-up/options')).toBe(0);
  });

  it('a stale step-up says "with passkey" and runs the passkey sheet on the same tap, then acts', async () => {
    const { user, api } = portal({ stepUpUntil: STALE });
    await user.click((await access()).getByRole('button', { name: /Sign out everywhere/ }));
    await user.click(screen.getByRole('button', { name: 'Sign out with passkey' }));
    await toasted('sara@studio.example signed out on 2 devices');
    expect(browser.startAuthentication).toHaveBeenCalledTimes(1);
    expect(api.count(`POST /v1/operator/accounts/${SARA}/sessions/revoke`)).toBe(1);
  });

  it('Enable on a disabled account confirms as a plain action and opens it again', async () => {
    const { user } = portal({ view: account({ status: 'DISABLED', activeSessionCount: 0, agentGrantCount: 0 }) });
    await user.click((await access()).getByRole('button', { name: /Enable account/ }));
    expect(screen.getByText(sentence('sara@studio.example can sign in again.'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enable' }));
    await toasted('sara@studio.example enabled');
    expect(await screen.findByRole('button', { name: /Disable account/ })).toBeInTheDocument();
  });

  it('a refusal the server explains shows in the row, and nothing changes', async () => {
    const { user } = portal({ extra: { [`POST /v1/operator/accounts/${SARA}/disable`]: () => fail(409, 'CONFLICT', { reason: 'USER_PENDING_REVIEW' }) } });
    await user.click((await access()).getByRole('button', { name: /Disable account/ }));
    await user.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This signup is waiting for review: approve or decline it in Signups.');
    expect(screen.getByRole('button', { name: 'Disable' })).toBeEnabled();
  });
});

describe('the reset link (AC2, design 12A)', () => {
  it('locks the password by default, shows the link once with a copy field, and never anywhere else', async () => {
    const { user, api, queryClient } = portal();
    await user.click((await access()).getByRole('button', { name: /Send reset link/ }));
    expect(screen.getByText(sentence('Make a one-time reset link for sara@studio.example.'))).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Lock the current password' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('button', { name: 'Make link' }));

    const field = await screen.findByLabelText('Reset link for sara@studio.example');
    expect(field).toHaveValue(LINK);
    expect(screen.getByText('Shown once. Leaving this page discards it.')).toBeInTheDocument();
    expect(screen.getByText('Their password no longer works, and they were signed out everywhere.')).toBeInTheDocument();
    expect(api.calls.find((c) => c.url.pathname.endsWith('/setup-link'))?.body).toEqual({ lock: true, validHours: 24 });
    // Not in the query cache, the URL, or a toast.
    expect(JSON.stringify(queryClient.getQueryData(operatorAccountKey(SARA)))).not.toContain(LINK);
    expect(window.location.href).not.toContain('setup#');
    expect(screen.queryAllByText(/setup#/).filter((el) => el.tagName !== 'INPUT')).toEqual([]);
  });

  it('without the lock the password keeps working; Done puts the row back', async () => {
    const { user, api } = portal();
    await user.click((await access()).getByRole('button', { name: /Send reset link/ }));
    await user.click(screen.getByRole('switch', { name: 'Lock the current password' }));
    await user.click(screen.getByRole('button', { name: 'Make link' }));
    expect(await screen.findByLabelText('Reset link for sara@studio.example')).toHaveValue(LINK);
    expect(screen.queryByText(/Their password no longer works/)).toBeNull();
    expect(api.calls.find((c) => c.url.pathname.endsWith('/setup-link'))?.body).toEqual({ lock: false, validHours: 24 });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByLabelText('Reset link for sara@studio.example')).toBeNull();
    expect(screen.getByRole('button', { name: /Send reset link/ })).toBeInTheDocument();
  });

  it('is gone after leaving the page and coming back', async () => {
    const { user } = portal();
    await user.click((await access()).getByRole('button', { name: /Send reset link/ }));
    await user.click(screen.getByRole('button', { name: 'Make link' }));
    expect(await screen.findByLabelText('Reset link for sara@studio.example')).toHaveValue(LINK);
    await user.click(screen.getByRole('link', { name: 'Signups' }));
    await user.click(await screen.findByRole('link', { name: 'Accounts' }));
    await user.click(await within(await screen.findByRole('list', { name: 'Accounts' })).findByRole('link', { name: /sara@studio\.example/ }));
    expect(await (await access()).findByRole('button', { name: /Send reset link/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('Reset link for sara@studio.example')).toBeNull();
  });
});

const billing = async () => within(await screen.findByRole('region', { name: 'Billing' }));
/** A grant row's label: the reason sits in its own <bdi>, so the label is matched whole. */
const grantLabel = (text: string) => (_: string, element: Element | null) => Boolean(element?.classList.contains('hp-you-row-label')) && element?.textContent === text;
const features = async () => within(await screen.findByRole('region', { name: 'Features' }));

describe('billing grants (MUT-462, design 14A)', () => {
  it('lists the grants after Access, each with where it stands; only an active one offers Revoke', async () => {
    portal({
      grants: [
        grantOf(),
        grantOf({ id: '77777777-aaaa-4aaa-8aaa-777777777777', reason: 'Old comp', revokedAt: '2026-10-21T09:00:00.000Z' }),
        grantOf({ id: '88888888-aaaa-4aaa-8aaa-888888888888', tier: 'FIRM', reason: 'Trial firm', expiresAt: '2026-10-25T00:00:00.000Z' }),
      ],
    });
    const rows = await billing();
    expect(await rows.findByText(grantLabel('Freelancer (legacy) · Pilot comp'))).toBeInTheDocument();
    expect(rows.getByText('Until Nov 26, 2026')).toBeInTheDocument();
    expect(rows.getByText('Revoked Oct 21, 2026')).toBeInTheDocument();
    expect(rows.getByText('Ended Oct 25, 2026')).toBeInTheDocument();
    expect(rows.getAllByRole('button', { name: 'Revoke' })).toHaveLength(1);
    const regions = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(regions.indexOf('Access')).toBeLessThan(regions.indexOf('Billing'));
    expect(regions.indexOf('Billing')).toBeLessThan(regions.indexOf('Features'));
    expect(regions.indexOf('Features')).toBeLessThan(regions.indexOf('Profiles'));
  });

  it('Grant coverage opens the drawer in the address; a grant with a reason and 90 days is sent, toasted, and listed', async () => {
    const { user, api, router } = portal();
    await user.click((await billing()).getByRole('button', { name: /Grant coverage/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`/operator/accounts/${SARA}?grant=new`));
    const drawer = within(await screen.findByRole('dialog', { name: 'Grant coverage' }));
    expect(drawer.getByRole('radio', { name: /Solo/ })).toBeChecked();
    await user.click(drawer.getByRole('radio', { name: /Firm/ }));
    await user.type(drawer.getByLabelText('Reason'), 'Pilot comp');
    await user.click(drawer.getByRole('button', { name: '90 days' }));
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    await toasted('Coverage granted to sara@studio.example');
    const sent = api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/billing-grants'))!.body as { tier: string; reason: string; expiresAt: string };
    expect(sent).toMatchObject({ tier: 'FIRM', reason: 'Pilot comp' });
    expect(new Date(sent.expiresAt).getDate()).toBe(new Date(NOW.getTime() + 90 * 86_400_000).getDate());
    await waitFor(() => expect(locationOf(router)).toBe(`/operator/accounts/${SARA}`));
    expect(await (await billing()).findByText(grantLabel('Firm · Pilot comp'))).toBeInTheDocument();
    expect(api.count('POST /v1/operator/step-up/options')).toBe(0);
  });

  // MUT-702 (ADR-275): the three plans on sale first, then legacy Freelancer; Solo is the default.
  it('offers Solo, Business, Firm and Freelancer (legacy), in that order; granting Business sends BUSINESS and lists it', async () => {
    const { user, api } = portal({ path: `/operator/accounts/${SARA}?grant=new` });
    const drawer = within(await screen.findByRole('dialog', { name: 'Grant coverage' }));
    const names = drawer.getAllByRole('radio').map((radio) => radio.closest('label')?.textContent ?? '');
    expect(names.map((name) => /^(Solo|Business|Firm|Freelancer \(legacy\))/.exec(name)?.[1])).toEqual(['Solo', 'Business', 'Firm', 'Freelancer (legacy)']);
    await user.click(drawer.getByRole('radio', { name: /Business/ }));
    await user.type(drawer.getByLabelText('Reason'), 'Pilot comp');
    await user.click(drawer.getByRole('button', { name: 'No end date' }));
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    await toasted('Coverage granted to sara@studio.example');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/billing-grants'))!.body).toEqual({ tier: 'BUSINESS', reason: 'Pilot comp' });
    expect(await (await billing()).findByText(grantLabel('Business · Pilot comp'))).toBeInTheDocument();
  });

  it('asks for a reason and a day after today before sending anything; No end date sends no expiry', async () => {
    const { user, api } = portal({ path: `/operator/accounts/${SARA}?grant=new` });
    const drawer = within(await screen.findByRole('dialog', { name: 'Grant coverage' }));
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    expect(drawer.getByText("Say why you're granting it.")).toBeInTheDocument();
    await user.type(drawer.getByLabelText('Reason'), 'Pilot comp');
    await user.clear(drawer.getByLabelText('Ends'));
    await user.type(drawer.getByLabelText('Ends'), '2026-10-01');
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    expect(drawer.getByText('Choose a day after today, or No end date.')).toBeInTheDocument();
    expect(api.count(`POST /v1/operator/accounts/${SARA}/billing-grants`)).toBe(0);
    await user.click(drawer.getByRole('button', { name: 'No end date' }));
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    await toasted('Coverage granted to sara@studio.example');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/billing-grants'))!.body).toEqual({ tier: 'SOLO', reason: 'Pilot comp' });
  });

  it('a stale step-up says "Grant with passkey" and runs the passkey sheet on the same tap', async () => {
    const { user, api } = portal({ stepUpUntil: STALE, path: `/operator/accounts/${SARA}?grant=new` });
    const drawer = within(await screen.findByRole('dialog', { name: 'Grant coverage' }));
    await user.type(drawer.getByLabelText('Reason'), 'Pilot comp');
    await user.click(drawer.getByRole('button', { name: 'Grant with passkey' }));
    await toasted('Coverage granted to sara@studio.example');
    expect(browser.startAuthentication).toHaveBeenCalledTimes(1);
    expect(api.count(`POST /v1/operator/accounts/${SARA}/billing-grants`)).toBe(1);
  });

  it('Revoke confirms in the row with what the person loses; Cancel puts it back; confirming revokes', async () => {
    const { user, api } = portal({ grants: [grantOf()] });
    const rows = await billing();
    await user.click(await rows.findByRole('button', { name: 'Revoke' }));
    expect(screen.getByText(sentence('sara@studio.example loses this Freelancer (legacy) coverage.'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(rows.getByRole('button', { name: 'Revoke' }));
    await user.click(within(screen.getByRole('group')).getByRole('button', { name: 'Revoke' }));
    await toasted('Coverage revoked for sara@studio.example');
    expect(api.count(`DELETE /v1/operator/accounts/${SARA}/billing-grants/${grantOf().id}`)).toBe(1);
    expect(await rows.findByText('Revoked Oct 27, 2026')).toBeInTheDocument();
  });

  it('on the operator’s own account there is no grant row and no drawer, even from the address (E10, MUT-527)', async () => {
    portal({ view: account({ id: OPERATOR_ID, operator: true }), path: `/operator/accounts/${OPERATOR_ID}?grant=new` });
    const rows = await billing();
    expect(await rows.findByText('No grants.')).toBeInTheDocument();
    expect(rows.queryByRole('button', { name: /Grant coverage/ })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('feature flags (MUT-462, design 15A)', () => {
  const claude = () => within(screen.getByRole('region', { name: 'Features' })).getByRole('switch', { name: /Connect Claude/ });
  const stateUrl = `PUT /v1/operator/accounts/${SARA}/features/agent_access/state`;

  it('turning one on asks why first, then sends it on with the reason', async () => {
    const { user, api } = portal();
    await features();
    expect(claude()).toHaveAttribute('aria-checked', 'false');
    expect(claude()).toHaveTextContent('They can connect their own Claude');
    await user.click(claude());
    expect(screen.getByText(sentence('sara@studio.example gets Connect Claude.'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(screen.getByText('Enter the reason.')).toBeInTheDocument();
    expect(api.count(stateUrl)).toBe(0);
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Asked for it');
    await user.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(claude()).toHaveAttribute('aria-checked', 'true'));
    expect(api.count(stateUrl)).toBe(1);
  });

  it('turning one off confirms in the row first, saying what goes with it', async () => {
    const { user, api } = portal({ view: account({ features: ['agent_access'], featureStates: [state('agent_access', 'them')] }) });
    await features();
    expect(claude()).toHaveTextContent('On for them');
    await user.click(claude());
    expect(screen.getByText(sentence('sara@studio.example loses Claude access, and any Claude they connected is disconnected now.'))).toBeInTheDocument();
    expect(api.count(stateUrl)).toBe(0);
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Misused');
    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(claude()).toHaveAttribute('aria-checked', 'false'));
    expect(api.count(stateUrl)).toBe(1);
  });

  it('says why each one is on or off: for everyone, turned off with its reason, or by them (inert)', async () => {
    const { user } = portal({
      view: account({
        featureStates: [
          state('saved_items', 'everyone'),
          state('budget', 'turned_off', { everyone: true, since: '2026-10-20T10:00:00.000Z', reason: 'Too early' }),
          state('agent_access', 'turned_off_by_them'),
        ],
      }),
    });
    const rows = await features();
    expect(rows.getByRole('switch', { name: /Saved items/ })).toHaveTextContent('On for everyone');
    const budget = rows.getByRole('switch', { name: /Budget/ });
    expect(budget).toHaveAttribute('aria-checked', 'false');
    expect(budget).toHaveTextContent('Turned off');
    expect(budget).toHaveTextContent('Too early');
    expect(claude()).toHaveAttribute('aria-disabled', 'true');
    await user.click(claude());
    expect(screen.queryByRole('textbox', { name: 'Reason' })).toBeNull();
  });

  it('a feature the server has off altogether reads “Off for everyone” and cannot be changed, grant or not', async () => {
    const { user } = portal({ view: account({ features: ['accountant_access'], featureStates: [state('accountant_access', 'unavailable')] }) });
    const row = (await features()).getByRole('switch', { name: /Accountant access/ });
    expect(row).toHaveTextContent('Off for everyone');
    expect(row).toHaveAttribute('aria-checked', 'false');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    await user.click(row);
    expect(screen.queryByRole('textbox', { name: 'Reason' })).toBeNull();
  });

  it('a refusal the server explains shows in the row, and the switch stays off', async () => {
    const { user } = portal({
      view: account({ status: 'PENDING_REVIEW' }),
      extra: { [`PUT /v1/operator/accounts/${SARA}/features/agent_access/state`]: () => fail(409, 'CONFLICT', { reason: 'USER_PENDING_REVIEW' }) },
    });
    await features();
    await user.click(claude());
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Asked for it');
    await user.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('This signup is waiting for review. Approve it first.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(claude()).toHaveAttribute('aria-checked', 'false');
  });

  it('reads in Arabic: الدفع and الميزات, with the flag named ربط Claude', async () => {
    localStorage.clear();
    portal({ me: operator('ar') });
    expect(await screen.findByRole('region', { name: 'الدفع' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'الميزات' })).getByRole('switch', { name: /ربط Claude/ })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'الدفع' })).getByRole('button', { name: /منح تغطية/ })).toBeInTheDocument();
  });
});

/** MUT-757 (design review 5A, P7–P8): the Pilot filter, the chip, the accountant, the ticks, and the grant form's pilot. */
describe('the pilot on Accounts (MUT-757)', () => {
  const ACCOUNTANT = '77777777-aaaa-4aaa-8aaa-777777777777';
  const DAY_MS = 86_400_000;
  const at = (days: number) => new Date(NOW.getTime() + days * DAY_MS).toISOString();
  const rowOf = (id: string, email: string, pilot: Record<string, unknown> | null, milestones?: Record<string, unknown>) => ({
    id,
    email,
    displayName: email.split('@')[0],
    status: 'ACTIVE',
    operator: false,
    lastSignInAt: null,
    features: [],
    pilot,
    ...(milestones ? { milestones } : {}),
  });
  const accountant = { id: ACCOUNTANT, email: 'nasser@acct.example', displayName: 'Nasser & Co' };
  const ROWS = [
    rowOf('00000000-0000-4000-8000-000000000001', 'lina@studio.example', { cohort: 'dec-2026', startedAt: at(-10), endsAt: '2027-01-27T10:00:00.000Z', referredBy: accountant }, { firstScanAt: at(-9), firstInvoiceAt: at(-8) }),
    rowOf('00000000-0000-4000-8000-000000000002', 'omar@studio.example', { cohort: 'dec-2026', startedAt: at(-50), endsAt: at(9), referredBy: accountant, watchConsentAt: null }, { firstScanAt: at(-40), firstInvoiceAt: null }),
    rowOf('00000000-0000-4000-8000-000000000003', 'rami@studio.example', { cohort: 'dec-2026', startedAt: at(-70), endsAt: at(-1), referredBy: null, watchConsentAt: '2026-10-01T09:00:00.000Z' }, { firstScanAt: null, firstInvoiceAt: null }),
  ];
  const listed: Handler = (request) => {
    const pilotOn = request.url.searchParams.get('pilot') === '1';
    const plainRow = rowOf(SARA, 'sara@studio.example', null);
    return ok({ data: pilotOn ? ROWS : [plainRow, { ...ROWS[0], milestones: undefined }], nextCursor: null, stepUpUntil: FRESH });
  };

  it('the Pilot filter keeps the testers, in the address, with the chip, the accountant and the two ticks', async () => {
    const { user, router, api } = portal({ path: '/operator/accounts', extra: { 'GET /v1/operator/accounts': listed } });
    const list = await screen.findByRole('list', { name: 'Accounts' });
    // Without the filter: the chip and the accountant, never the ticks.
    expect(within(list).getByText(/^Pilot · ends .*2027$/)).toBeInTheDocument();
    expect(within(list).queryByText(/Scan/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Pilot', pressed: false }));
    await waitFor(() => expect(locationOf(router)).toBe('/operator/accounts?pilot=1'));
    expect(api.calls.some((c) => c.url.pathname === '/v1/operator/accounts' && c.url.searchParams.get('pilot') === '1')).toBe(true);
    const lines = (await screen.findAllByTestId('pilot-line')).map((l) => l.textContent);
    expect(lines).toEqual([
      'Accountant: Nasser & Co · ✓ Scan · ✓ Invoice',
      'Accountant: Nasser & Co · – Not agreed to watching · ✓ Scan · – Invoice',
      expect.stringMatching(/^✓ Agreed to watching · .+ · – Scan · – Invoice$/),
    ]);
    const filtered = screen.getByRole('list', { name: 'Accounts' });
    expect(within(filtered).getByText('9 days left')).toHaveClass('badge-warning');
    expect(within(filtered).getByText('Ended')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pilot', pressed: true })).toBeInTheDocument();
  });

  it('grants a pilot: the cohort, and the accountant found by email', async () => {
    const lookup: Handler = (request) => {
      const email = request.url.searchParams.get('email');
      if (email) return ok({ account: email === 'nasser@acct.example' ? { ...accountant, status: 'ACTIVE' } : null, stepUpUntil: FRESH });
      return ok({ data: [], nextCursor: null, stepUpUntil: FRESH });
    };
    const { user, api } = portal({ path: `/operator/accounts/${SARA}?grant=new`, extra: { 'GET /v1/operator/accounts': lookup } });
    const drawer = within(await screen.findByRole('dialog', { name: 'Grant coverage' }));
    await user.click(drawer.getByRole('radio', { name: /Business/ }));
    await user.type(drawer.getByLabelText('Reason'), 'pilot Nasser');
    await user.click(drawer.getByRole('button', { name: 'No end date' }));
    await user.type(drawer.getByLabelText('Pilot cohort'), 'dec-2026');
    expect(drawer.getByText('Ends in 60 days')).toBeInTheDocument();
    await user.type(drawer.getByLabelText("Referring accountant's email"), 'nobody@acct.example');
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    expect(await drawer.findByText('No account with this email.')).toBeInTheDocument();
    expect(api.count(`POST /v1/operator/accounts/${SARA}/billing-grants`)).toBe(0);

    await user.clear(drawer.getByLabelText("Referring accountant's email"));
    await user.type(drawer.getByLabelText("Referring accountant's email"), 'nasser@acct.example');
    // MUT-777: the tester's yes, recorded on their behalf.
    await user.click(drawer.getByRole('checkbox', { name: 'The tester agreed to watched and recorded sessions' }));
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    await toasted('Coverage granted to sara@studio.example');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/billing-grants'))!.body).toEqual({ tier: 'BUSINESS', reason: 'pilot Nasser', cohort: 'dec-2026', referredByUserId: ACCOUNTANT, watchConsent: true });
  });

  it('says what is wrong before sending: a cohort that is not a slug, an accountant without a cohort', async () => {
    const { user, api } = portal({ path: `/operator/accounts/${SARA}?grant=new` });
    const drawer = within(await screen.findByRole('dialog', { name: 'Grant coverage' }));
    await user.type(drawer.getByLabelText('Reason'), 'pilot');
    await user.type(drawer.getByLabelText('Pilot cohort'), 'Rana Haddad');
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    expect(await drawer.findByText('Lowercase letters, digits, dots and dashes only.')).toBeInTheDocument();
    await user.clear(drawer.getByLabelText('Pilot cohort'));
    await user.type(drawer.getByLabelText("Referring accountant's email"), 'nasser@acct.example');
    await user.click(drawer.getByRole('button', { name: 'Grant' }));
    expect(await drawer.findByText('Add a pilot cohort first.')).toBeInTheDocument();
    expect(api.count(`POST /v1/operator/accounts/${SARA}/billing-grants`)).toBe(0);
  });
});

/** The server's answer for one person's approval (OperatorProvisioningApproval). */
const approvalOf = (overrides: Record<string, unknown> = {}) => ({
  userId: SARA,
  enabled: false,
  createLimitPerDay: null,
  lookupLimitPerDay: null,
  defaults: { createLimitPerDay: 50, lookupLimitPerDay: 100 },
  createdToday: 0,
  lookupsToday: 0,
  ...overrides,
});

/** Stubs the three approval routes over one mutable approval; PUT is a full replace, DELETE keeps the limits. */
function approvalRoutes(start: Record<string, unknown>, userId = SARA) {
  let current = approvalOf(start);
  const path = `/v1/operator/accounts/${userId}/accountant-provisioning`;
  return {
    [`GET ${path}`]: () => ok(current),
    [`PUT ${path}`]: (request: { body: unknown }) => {
      const body = request.body as { createLimitPerDay?: number | null; lookupLimitPerDay?: number | null };
      current = { ...current, enabled: true, createLimitPerDay: body.createLimitPerDay ?? null, lookupLimitPerDay: body.lookupLimitPerDay ?? null };
      return ok(current);
    },
    [`DELETE ${path}`]: () => {
      current = { ...current, enabled: false };
      return ok(current);
    },
  } satisfies Record<string, Handler>;
}

const customers = async () => within(await screen.findByRole('region', { name: 'Accountant clients' }));
const PROVISIONING = `/v1/operator/accounts/${SARA}/accountant-provisioning`;

describe('accountant customers: the approval (design operator-accountant-approval)', () => {
  it('a person who is not approved shows the switch off, and turning it on approves them at once', async () => {
    const { user, api } = portal({ extra: approvalRoutes({}) });
    const group = await customers();
    const flag = await group.findByRole('switch', { name: /Create client accounts/ });
    expect(flag).toHaveAttribute('aria-checked', 'false');
    expect(flag).toHaveTextContent('Not approved');
    await user.click(flag);
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Accountant clients' })).getByRole('switch', { name: /Create client accounts/ })).toHaveAttribute('aria-checked', 'true'));
    const put = api.calls.find((c) => c.method === 'PUT' && c.url.pathname === PROVISIONING)!;
    expect(put.body).toEqual({ createLimitPerDay: null, lookupLimitPerDay: null });
  });

  it('an approved person shows today’s counts and both limits, the default until one is set', async () => {
    portal({ extra: approvalRoutes({ enabled: true, createdToday: 3, lookupsToday: 12 }) });
    const group = await customers();
    expect(await group.findByRole('switch', { name: /Create client accounts/ })).toHaveTextContent('Today · 3 of 50 created · 12 of 100 looked up');
    expect(group.getByRole('button', { name: /Created per day/ })).toHaveTextContent('50 (default)');
    expect(group.getByRole('button', { name: /Lookups per day/ })).toHaveTextContent('100 (default)');
  });

  it('withdrawing confirms in the row first, then removes the approval and keeps the limits', async () => {
    const { user, api } = portal({ extra: approvalRoutes({ enabled: true, createLimitPerDay: 25 }) });
    await user.click(await (await customers()).findByRole('switch', { name: /Create client accounts/ }));
    expect(screen.getByText(sentence('Stop sara@studio.example creating client accounts?'))).toBeInTheDocument();
    expect(api.count(`DELETE ${PROVISIONING}`)).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(api.count(`DELETE ${PROVISIONING}`)).toBe(1));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Accountant clients' })).getByRole('switch', { name: /Create client accounts/ })).toHaveAttribute('aria-checked', 'false'));
  });

  it('Cancel on the withdraw confirm leaves them approved', async () => {
    const { user, api } = portal({ extra: approvalRoutes({ enabled: true }) });
    await user.click(await (await customers()).findByRole('switch', { name: /Create client accounts/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.count(`DELETE ${PROVISIONING}`)).toBe(0);
    expect(within(screen.getByRole('region', { name: 'Accountant clients' })).getByRole('switch', { name: /Create client accounts/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('setting a limit saves it with the other limit kept; a blank limit goes back to the default', async () => {
    const { user, api } = portal({ extra: approvalRoutes({ enabled: true, lookupLimitPerDay: 40 }) });
    const group = await customers();
    await user.click(await group.findByRole('button', { name: /Created per day/ }));
    const input = screen.getByRole('spinbutton', { name: 'Created per day' });
    await user.clear(input);
    await user.type(input, '25');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Accountant clients' })).getByRole('button', { name: /Created per day/ })).toHaveTextContent('25'));
    expect(api.calls.filter((c) => c.method === 'PUT' && c.url.pathname === PROVISIONING).at(-1)!.body).toEqual({ createLimitPerDay: 25, lookupLimitPerDay: 40 });

    await user.click(within(screen.getByRole('region', { name: 'Accountant clients' })).getByRole('button', { name: /Lookups per day/ }));
    await user.clear(screen.getByRole('spinbutton', { name: 'Lookups per day' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Accountant clients' })).getByRole('button', { name: /Lookups per day/ })).toHaveTextContent('100 (default)'));
    expect(api.calls.filter((c) => c.method === 'PUT' && c.url.pathname === PROVISIONING).at(-1)!.body).toEqual({ createLimitPerDay: 25, lookupLimitPerDay: null });
  });

  it('a limit that is not a whole number from 1 to 1000 says so and sends nothing', async () => {
    const { user, api } = portal({ extra: approvalRoutes({ enabled: true }) });
    await user.click(await (await customers()).findByRole('button', { name: /Created per day/ }));
    const input = screen.getByRole('spinbutton', { name: 'Created per day' });
    await user.clear(input);
    await user.type(input, '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('A whole number from 1 to 1000.')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await user.clear(input);
    await user.type(input, '1001');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('A whole number from 1 to 1000.')).toBeInTheDocument();
    expect(api.count(`PUT ${PROVISIONING}`)).toBe(0);
  });

  it('Cancel closes the limit editor without saving', async () => {
    const { user, api } = portal({ extra: approvalRoutes({ enabled: true }) });
    await user.click(await (await customers()).findByRole('button', { name: /Created per day/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(api.count(`PUT ${PROVISIONING}`)).toBe(0);
  });

  it('a lapsed step-up opens the passkey sheet, then approves', async () => {
    browser.startAuthentication.mockResolvedValue(ASSERTION);
    const { user, api } = portal({ stepUpUntil: STALE, extra: approvalRoutes({}) });
    await user.click(await (await customers()).findByRole('switch', { name: /Create client accounts/ }));
    await waitFor(() => expect(api.count(`PUT ${PROVISIONING}`)).toBe(1));
    expect(browser.startAuthentication).toHaveBeenCalledTimes(1);
  });

  it('a failed save shows the failure in the group and the switch stays off', async () => {
    const routes = approvalRoutes({});
    const { user } = portal({ extra: { ...routes, [`PUT ${PROVISIONING}`]: () => fail(500, 'INTERNAL') } });
    await user.click(await (await customers()).findByRole('switch', { name: /Create client accounts/ }));
    expect(await screen.findByText("That didn't go through. Try again.")).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Accountant clients' })).getByRole('switch', { name: /Create client accounts/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('the operator’s own account shows the switch but cannot be toggled', async () => {
    const own = account({ id: OPERATOR_ID, operator: true });
    const { user, api } = portal({ view: own, path: `/operator/accounts/${OPERATOR_ID}`, extra: approvalRoutes({ userId: OPERATOR_ID }, OPERATOR_ID) });
    const flag = await (await customers()).findByRole('switch', { name: /Create client accounts/ });
    expect(flag).toHaveAttribute('aria-disabled', 'true');
    await user.click(flag);
    expect(api.count(`PUT /v1/operator/accounts/${OPERATOR_ID}/accountant-provisioning`)).toBe(0);
  });

  it('reads in Arabic: عملاء المحاسب, with the counts and limits in Arabic words', async () => {
    localStorage.clear();
    portal({ me: operator('ar'), extra: approvalRoutes({ enabled: true, createdToday: 3, lookupsToday: 12 }) });
    const group = within(await screen.findByRole('region', { name: 'عملاء المحاسب' }));
    expect(await group.findByRole('switch', { name: /إنشاء حسابات للعملاء/ })).toHaveTextContent('اليوم');
    expect(group.getByRole('button', { name: /الإنشاء في اليوم/ })).toBeInTheDocument();
  });
});
