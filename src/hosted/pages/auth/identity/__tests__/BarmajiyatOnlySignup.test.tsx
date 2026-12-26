import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { emptyProfileRoutes, fail, me, ok, renderPortal, stubApi, type Handler } from '../../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../../i18n/HostedLanguageProvider';
import { dropNewAccountProof } from '../newAccountProof';

/** MUT-2598/2599/2600: while new accounts are made through Barmajiyat only, no page asks for a new password. */

const STATE = 'b'.repeat(32);
const ID_TOKEN = 'barmajiyat.id.token';
const LINK_TOKEN = 'k'.repeat(43);
const BUTTON = 'Continue with Barmajiyat';
const doors = (barmajiyatSignupOnly: boolean) => () =>
  ok({ signup: true, recovery: true, malafatSignIn: false, barmajiyatSignIn: true, barmajiyatSignupOnly, signInCode: false, starterPlan: false, openSignup: true, deviceSignupCaptcha: false, support: false });

const routes = (extra: Record<string, Handler> = {}): Record<string, Handler> => ({
  ...emptyProfileRoutes(),
  'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
  'GET /v1/self-service': doors(true),
  ...extra,
});

const firmCheck = () =>
  ok({ invitationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', firmName: 'Haddad & Partners', inviterName: 'Rana Haddad', role: 'SUBMITTER', maskedEmail: 's•••@khoury-cpa.com', account: 'new', expiresAt: '2026-12-10T10:00:00.000Z', termsVersion: '2026-10-19' });
const setupCheck = (purpose: 'SETUP' | 'SIGNUP') => () => ok({ state: 'valid', email: 'nour@firm.ps', locale: 'en', purpose, expiresAt: '2026-10-19T09:00:00.000Z', termsVersion: '2026-10-19', barmajiyat: true });

/** Back from the Barmajiyat page, headed to `next`. */
const arrive = (next: string) => {
  sessionStorage.setItem('mtb3a.identity.pending', JSON.stringify({ state: STATE, at: Date.now(), next }));
  return `/identity/return#idToken=${ID_TOKEN}&state=${STATE}`;
};
/** The first exchange finds no linked account; the one after the account is made signs in. */
const exchange = (accountExists: boolean): Handler => {
  let calls = 0;
  return () => (calls++ === 0 ? ok({ state: 'needs_link', email: 'nour@firm.ps', emailVerified: true, accountExists }) : ok({ state: 'signed_in', me: me() }));
};
const bodyOf = (api: { calls: Array<{ method: string; url: URL; body: unknown }> }, path: string) => api.calls.find((c) => c.method === 'POST' && c.url.pathname === path)?.body;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  dropNewAccountProof();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe('/signup', () => {
  it('shows only the Barmajiyat button', async () => {
    stubApi(routes());
    renderPortal('/signup');
    expect(await screen.findByRole('button', { name: BUTTON })).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('keeps the address form while the setting is off', async () => {
    stubApi(routes({ 'GET /v1/self-service': doors(false) }));
    renderPortal('/signup');
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: BUTTON })).toBeNull();
  });
});

describe('a team invitation to a new address', () => {
  it('asks for Barmajiyat, not a password', async () => {
    stubApi(routes({ 'POST /v1/invitations/check': firmCheck }));
    renderPortal(`/firm-invite#${LINK_TOKEN}`);
    expect(await screen.findByRole('button', { name: BUTTON })).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it('back from Barmajiyat, makes the account on that proof and signs in with it', async () => {
    sessionStorage.setItem('mtb3a-firm-invite', LINK_TOKEN);
    const api = stubApi(
      routes({
        'POST /v1/auth/identity': exchange(false),
        'POST /v1/invitations/check': firmCheck,
        'POST /v1/invitations/redeem': () => ok({ email: 'nour@firm.ps', status: 'ACTIVE', invitationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, 201),
      }),
    );
    const { user } = renderPortal(arrive('/firm-invite'));
    await user.click(await screen.findByRole('checkbox'));
    expect(screen.queryByLabelText('Password')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(bodyOf(api, '/v1/invitations/redeem')).toMatchObject({ token: LINK_TOKEN, idToken: ID_TOKEN }));
    expect(bodyOf(api, '/v1/invitations/redeem')).not.toHaveProperty('password');
    await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/auth/identity')).toHaveLength(2));
  });

  it('another address: says which one, and offers Barmajiyat again', async () => {
    sessionStorage.setItem('mtb3a-firm-invite', LINK_TOKEN);
    stubApi(
      routes({
        'POST /v1/auth/identity': exchange(false),
        'POST /v1/invitations/check': firmCheck,
        'POST /v1/invitations/redeem': () => fail(403, 'INVITE_EMAIL_MISMATCH', { maskedEmail: 's•••@khoury-cpa.com' }),
      }),
    );
    const { user } = renderPortal(arrive('/firm-invite'));
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Use the Barmajiyat account for');
    expect(screen.getByRole('button', { name: BUTTON })).toBeInTheDocument();
  });
});

describe('/setup for an account made for someone', () => {
  it('asks for Barmajiyat first and keeps the link for the way back', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'https://portal.example.test' });
    stubApi(routes({ 'POST /v1/account-setup/check': setupCheck('SETUP') }));
    const { user } = renderPortal(`/setup#${LINK_TOKEN}`);
    await user.click(await screen.findByRole('button', { name: BUTTON }));
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(sessionStorage.getItem('mtb3a.identity.setup-token')).toBe(LINK_TOKEN);
    expect(assign).toHaveBeenCalledOnce();
  });

  it('back from Barmajiyat, saves with the proof and no password', async () => {
    sessionStorage.setItem('mtb3a.identity.setup-token', LINK_TOKEN);
    const api = stubApi(
      routes({
        'POST /v1/auth/identity': exchange(true),
        'POST /v1/account-setup/check': setupCheck('SETUP'),
        'POST /v1/account-setup': () => ok({ email: 'nour@firm.ps' }),
      }),
    );
    const { user } = renderPortal(arrive('/setup'));
    await user.click(await screen.findByRole('checkbox', { name: /terms of service/ }));
    expect(screen.queryByLabelText('New password')).toBeNull();
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => expect(bodyOf(api, '/v1/account-setup')).toMatchObject({ token: LINK_TOKEN, idToken: ID_TOKEN }));
    expect(bodyOf(api, '/v1/account-setup')).not.toHaveProperty('password');
  });

  it('a mailed sign-up link starts again through Barmajiyat', async () => {
    stubApi(routes({ 'POST /v1/account-setup/check': setupCheck('SIGNUP') }));
    renderPortal(`/setup#${LINK_TOKEN}`);
    expect(await screen.findByRole('button', { name: BUTTON })).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).toBeNull();
  });
});
