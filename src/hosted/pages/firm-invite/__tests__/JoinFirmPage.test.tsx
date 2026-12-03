import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { MeFirmInvitation } from '../../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const track = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()), trackPortal: track }));

/** MUT-1130 (MUT-306): "Join {firm}?" from the mailed link and from the switcher; every unusable link (AC5, AC6). */

const TOKEN = 'k'.repeat(43);
const INVITATION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PASSWORD = 'a long enough passphrase';
const check = (over: Record<string, unknown> = {}) => ({
  invitationId: INVITATION,
  firmName: 'Haddad & Partners',
  inviterName: 'Rana Haddad',
  role: 'SUBMITTER',
  maskedEmail: 's•••@khoury-cpa.com',
  account: 'existing',
  expiresAt: '2026-12-10T10:00:00.000Z',
  termsVersion: '2026-10-19',
  ...over,
});
const invitation: MeFirmInvitation = { id: INVITATION, firmName: 'Haddad & Partners', role: 'SUBMITTER', invitedByName: 'Rana Haddad', expiresAt: '2026-12-10T10:00:00.000Z' };
const signedIn = (invitations: MeFirmInvitation[] = []) => ({ ...me([profile({ id: ORG_A, name: 'Own books', owned: true, isPersonalDefault: true, writerOfRecord: null })]), invitations });

function routes(session: boolean, extra: Record<string, Handler> = {}): Record<string, Handler> {
  let live = session;
  const signIn = extra['POST /v1/sessions'];
  return {
    ...emptyProfileRoutes(),
    'GET /v1/me': () => (live ? ok(signedIn([invitation])) : fail(401, 'UNAUTHENTICATED')),
    'GET /v1/billing': () => ok({ configured: false }),
    'POST /v1/invitations/check': () => ok(check()),
    ...extra,
    ...(signIn ? { 'POST /v1/sessions': (r) => { live = true; return signIn(r); } } : {}),
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe('signed out', () => {
  it('an existing account: the question, who invited, and Sign in that comes back here', async () => {
    const stub = stubApi(routes(false));
    const { router } = renderPortal(`/firm-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Join Haddad & Partners?' })).toBeInTheDocument();
    expect(screen.getByText('As Submitter · invited by Rana Haddad')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in?next=%2Ffirm-invite');
    expect(locationOf(router)).toBe('/firm-invite');
    expect(stub.calls.find((c) => c.url.pathname === '/v1/invitations/check')?.body).toEqual({ token: TOKEN });
    expect(sessionStorage.getItem('mtb3a-firm-invite')).toBe(TOKEN);
  });

  it('a new address sets a password, signs in, then sees the question', async () => {
    const stub = stubApi(
      routes(false, {
        'POST /v1/invitations/check': () => ok(check({ account: 'new' })),
        'POST /v1/invitations/redeem': () => ok({ email: 'sami@khoury-cpa.com', status: 'ACTIVE', invitationId: INVITATION }, 201),
        'POST /v1/sessions': () => ok(signedIn([invitation])),
      }),
    );
    const { user } = renderPortal(`/firm-invite#${TOKEN}`);
    expect(await screen.findByLabelText('Email')).toHaveValue('s•••@khoury-cpa.com');
    await user.type(screen.getByLabelText('Name'), 'Sami Khoury');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument();
    expect(stub.calls.find((c) => c.url.pathname === '/v1/invitations/redeem')?.body).toMatchObject({ token: TOKEN, password: PASSWORD, displayName: 'Sami Khoury', acceptedTermsVersion: '2026-10-19' });
    expect(stub.calls.find((c) => c.url.pathname === '/v1/sessions')?.body).toEqual({ email: 'sami@khoury-cpa.com', password: PASSWORD });
  });

  it('a short password is refused before anything is sent', async () => {
    const stub = stubApi(routes(false, { 'POST /v1/invitations/check': () => ok(check({ account: 'new' })) }));
    const { user } = renderPortal(`/firm-invite#${TOKEN}`);
    await user.type(await screen.findByLabelText('Password'), 'short');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(stub.count('POST /v1/invitations/redeem')).toBe(0);
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
  });

  it('an account that exists after all (409) goes to Sign in', async () => {
    stubApi(routes(false, { 'POST /v1/invitations/check': () => ok(check({ account: 'new' })), 'POST /v1/invitations/redeem': () => fail(409, 'CONFLICT', { reason: 'ACCOUNT_EXISTS' }) }));
    const { user } = renderPortal(`/firm-invite#${TOKEN}`);
    await user.type(await screen.findByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
  });
});

describe('signed in', () => {
  it('Join lands in the firm; a submitter on Expenses (DR2), and the accept is counted with its days', async () => {
    const stub = stubApi(routes(true, { [`POST /v1/invitations/${INVITATION}/accept`]: () => ok({ profileId: ORG_B, role: 'SUBMITTER' }) }));
    const { user, router } = renderPortal(`/firm-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}/expenses`));
    expect(stub.count(`POST /v1/invitations/${INVITATION}/accept`)).toBe(1);
    expect(track).toHaveBeenCalledWith('invite_accepted', { days_to_accept: expect.any(Number) });
    expect(sessionStorage.getItem('mtb3a-firm-invite')).toBeNull();
  });

  it('Decline ends it and returns to their own profiles', async () => {
    const stub = stubApi(routes(true, { [`POST /v1/invitations/${INVITATION}/decline`]: () => new Response(null, { status: 204 }) }));
    const { user, router } = renderPortal(`/firm-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(locationOf(router)).toMatch(new RegExp(`^/(p/${ORG_A})?$`)));
    expect(stub.count(`POST /v1/invitations/${INVITATION}/decline`)).toBe(1);
  });

  it('Not now leaves without calling anything', async () => {
    const stub = stubApi(routes(true));
    const { user, router } = renderPortal(`/firm-invite#${TOKEN}`);
    await user.click(await screen.findByRole('link', { name: 'Not now' }));
    await waitFor(() => expect(locationOf(router)).not.toBe('/firm-invite'));
    expect(stub.calls.filter((c) => c.url.pathname.includes('/accept') || c.url.pathname.includes('/decline'))).toHaveLength(0);
  });

  it('another address signed in: the masked address and Sign out and continue', async () => {
    stubApi(routes(true, { [`POST /v1/invitations/${INVITATION}/accept`]: () => fail(403, 'INVITE_EMAIL_MISMATCH', { maskedEmail: 'l•••@gmail.com' }) }));
    const { user } = renderPortal(`/firm-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: /This invitation is for .*l•••@gmail\.com/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out and continue' })).toBeInTheDocument();
  });

  it('a firm that filled up meanwhile says it is full and who to ask', async () => {
    stubApi(routes(true, { [`POST /v1/invitations/${INVITATION}/accept`]: () => fail(409, 'PLAN_LIMIT', { limit: 'members', used: 5, cap: 5 }) }));
    const { user } = renderPortal(`/firm-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    expect(await screen.findByText('Haddad & Partners is full. Ask Rana Haddad.')).toBeInTheDocument();
  });
});

describe('a link that cannot be used (AC6)', () => {
  it.each([
    ['expired', 'This invitation has expired. Ask for a new one.'],
    ['used', 'This invitation was already used.'],
    ['revoked', 'This invitation was withdrawn.'],
  ])('%s', async (state, sentence) => {
    stubApi(routes(false, { 'POST /v1/invitations/check': () => fail(410, 'SETUP_LINK_UNUSABLE', { state }) }));
    renderPortal(`/firm-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: sentence })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
  });

  it('an unknown or replaced link reads as not valid', async () => {
    stubApi(routes(false, { 'POST /v1/invitations/check': () => fail(422, 'VALIDATION_FAILED') }));
    renderPortal(`/firm-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: "This invitation isn't valid. Ask for a new one." })).toBeInTheDocument();
  });

  it('an accept answered 410 shows the sentence in place of the question', async () => {
    stubApi(routes(true, { [`POST /v1/invitations/${INVITATION}/accept`]: () => fail(410, 'SETUP_LINK_UNUSABLE', { state: 'revoked' }) }));
    const { user } = renderPortal(`/firm-invite#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: 'This invitation was withdrawn.' })).toBeInTheDocument();
  });
});

describe('from the profile switcher', () => {
  it('You › Profiles lists the invitation as Invited, and it reopens the question', async () => {
    stubApi(routes(true));
    const { user, router } = renderPortal(`/p/${ORG_A}/you`);
    const row = await screen.findByRole('button', { name: /Haddad & Partners/ });
    expect(within(row).getByText('Invited')).toBeInTheDocument();
    await user.click(row);
    await waitFor(() => expect(locationOf(router)).toBe(`/firm-invite?id=${INVITATION}`));
    expect(await screen.findByRole('heading', { name: 'Join Haddad & Partners?' })).toBeInTheDocument();
  });

  it('an invitation that is no longer on /v1/me goes home', async () => {
    stubApi({ ...routes(true), 'GET /v1/me': () => ok(signedIn([])) });
    const { router } = renderPortal(`/firm-invite?id=${INVITATION}`);
    await waitFor(() => expect(locationOf(router)).not.toMatch(/firm-invite/));
  });

  it('Arabic first: the question and the buttons', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    stubApi(routes(false));
    renderPortal(`/firm-invite#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'الانضمام إلى Haddad & Partners؟' })).toBeInTheDocument();
    expect(screen.getByText('بصفة مقدّم مصاريف · دعاك Rana Haddad')).toBeInTheDocument();
  });
});
