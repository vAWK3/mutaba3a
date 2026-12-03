import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-1099 (ux.md F-3): `/owner-invite`: signed out, signup, signed in (accept, decline), another account, ended, gone. */

const TOKEN = 'k'.repeat(43);
const STUDIO = '55555555-5555-4555-8555-555555555555';
const CHECK = 'POST /v1/owner-invites/check';
const ACCEPT = 'POST /v1/owner-invites/accept';
const DECLINE = 'POST /v1/owner-invites/decline';
const SIGNUP = 'POST /v1/owner-invites/signup';
const PASSWORD = 'a long enough passphrase';

const invite = { kind: 'CO_OWNER', profileName: 'Sader Studio', inviterName: 'Basel Sader', maskedEmail: 'r***@studio.ps', state: 'open', expiresAt: '2026-12-17T10:00:00.000Z', termsVersion: '2026-10-19' };
const shared = profile({ id: STUDIO, name: 'Sader Studio', owned: true, writerOfRecord: null, type: 'BUSINESS' });
const signedInMe = () => me([profile({ owned: true, isPersonalDefault: true }), shared]);

function routes(signedIn: boolean, extra: Record<string, Handler> = {}): Record<string, Handler> {
  let session = signedIn;
  const signIn = extra['POST /v1/sessions'];
  return {
    ...emptyProfileRoutes(),
    'GET /v1/me': () => (session ? ok(signedInMe()) : fail(401, 'UNAUTHENTICATED')),
    'GET /v1/billing': () => ok({ configured: false }),
    [CHECK]: () => ok(invite),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
    ...extra,
    ...(signIn
      ? {
          'POST /v1/sessions': (request) => {
            session = true;
            return signIn(request);
          },
        }
      : {}),
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe('/owner-invite', () => {
  it('signed out: strips the token, checks it in the body, names the inviter and the profile', async () => {
    const api = stubApi(routes(false));
    const { router } = renderPortal(`/owner-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Basel Sader invited you to Sader Studio' })).toBeInTheDocument();
    expect(locationOf(router)).toBe('/owner-invite');
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === CHECK)?.body).toEqual({ token: TOKEN });
    expect(screen.getByRole('link', { name: 'Sign in to accept' })).toHaveAttribute('href', '/sign-in?next=%2Fowner-invite');
    expect(screen.getByRole('button', { name: 'Create an account' })).toBeInTheDocument();
    expect(sessionStorage.getItem('mtb3a-owner-invite')).toBe(TOKEN);
  });

  it('Create an account: the address fixed, then signup, sign-in and the shared profile (AC4, AC5)', async () => {
    fakeTurnstile('pass');
    const api = stubApi(
      routes(false, {
        [SIGNUP]: () => ok({ email: 'reem@studio.ps', status: 'ACTIVE', profileId: STUDIO, profileName: 'Sader Studio' }, 201),
        'POST /v1/sessions': () => ok(signedInMe()),
      }),
    );
    const { user, router } = renderPortal(`/owner-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Create an account' }));
    expect(screen.getByLabelText('Email')).toHaveValue('r***@studio.ps');
    await user.type(screen.getByLabelText('Your name'), 'Reem Khoury');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Create account and join' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${STUDIO}`));
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === SIGNUP)?.body).toMatchObject({ token: TOKEN, password: PASSWORD, displayName: 'Reem Khoury' });
    expect(trackPortal).toHaveBeenCalledWith('co_owner_accepted', { via: 'signup' });
  });

  it('signed in: Accept lands on the shared profile (AC5)', async () => {
    const api = stubApi(routes(true, { [ACCEPT]: () => ok({ profileId: STUDIO, profileName: 'Sader Studio' }) }));
    const { user, router } = renderPortal(`/owner-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Join Sader Studio?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${STUDIO}`));
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === ACCEPT)?.headers.get('Idempotency-Key')).toMatch(/.+/);
    expect(trackPortal).toHaveBeenCalledWith('co_owner_accepted', { via: 'signed_in' });
  });

  it('signed in: Decline needs no confirm and says so', async () => {
    const api = stubApi(routes(true, { [DECLINE]: () => new Response(null, { status: 204 }) }));
    const { user } = renderPortal(`/owner-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(await screen.findByRole('heading', { name: 'Invitation declined' })).toBeInTheDocument();
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === DECLINE)?.body).toEqual({ token: TOKEN });
  });

  it('signed in as another account: sign out and use another account', async () => {
    stubApi(routes(true, { [ACCEPT]: () => fail(403, 'INVITE_EMAIL_MISMATCH', { maskedEmail: 'r***@studio.ps' }) }));
    const { user } = renderPortal(`/owner-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Accept' }));
    expect(await screen.findByRole('heading', { name: 'This invitation was sent to another address' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out and use another account' })).toBeInTheDocument();
  });

  it('already an owner', async () => {
    stubApi(routes(true, { [ACCEPT]: () => fail(409, 'CONFLICT', { reason: 'ALREADY_OWNER' }) }));
    const { user } = renderPortal(`/owner-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Accept' }));
    expect(await screen.findByRole('heading', { name: 'You already own Sader Studio' })).toBeInTheDocument();
  });

  it('ended after 14 days, and no longer available when cancelled', async () => {
    stubApi(routes(false, { [CHECK]: () => ok({ ...invite, state: 'expired' }) }));
    renderPortal(`/owner-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'This invitation has ended' })).toBeInTheDocument();
    expect(screen.getByText('Ask Basel Sader for a new one.')).toBeInTheDocument();
  });

  it('gone: cancelled, declined or used', async () => {
    stubApi(routes(false, { [CHECK]: () => fail(404, 'NOT_FOUND', { reason: 'INVITE_CANCELLED' }) }));
    renderPortal(`/owner-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'This invitation is no longer available' })).toBeInTheDocument();
  });

  it('a handover request (MUT-834): Take over, billing line, no signup', async () => {
    stubApi(routes(true, { [CHECK]: () => ok({ ...invite, kind: 'HANDOVER' }), [ACCEPT]: () => fail(409, 'PLAN_LIMIT', { limit: 'businesses', cap: 1, plan: 'starter' }) }));
    const { user } = renderPortal(`/owner-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Take over Sader Studio?' })).toBeInTheDocument();
    expect(screen.getByText('Billing moves to you.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Take over' }));
    expect(await screen.findByText(/Your plan has room for 1 businesses\./)).toBeInTheDocument();
  });
});
