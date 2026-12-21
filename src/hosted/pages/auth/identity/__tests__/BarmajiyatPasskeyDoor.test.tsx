import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { emptyProfileRoutes, fail, me, ok, renderPortal, stubApi } from '../../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../../i18n/HostedLanguageProvider';

/** BAR-58 / BAR-59 (ADR-720, passkey plan rules 1-2): the quiet "Passkey" link runs the Barmajiyat ceremony in place. */

const door = vi.hoisted(() => ({ usable: vi.fn(), signIn: vi.fn() }));
vi.mock('../../../../passkeys/barmajiyatPasskey', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../passkeys/barmajiyatPasskey')>();
  return { ...real, inPlaceUsable: door.usable, signInWithBarmajiyatPasskey: door.signIn };
});
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn() }));
vi.mock('@simplewebauthn/browser', async (importOriginal) => {
  const real = await importOriginal<typeof import('@simplewebauthn/browser')>();
  return { ...real, startAuthentication: browser.startAuthentication, browserSupportsWebAuthn: () => true, browserSupportsWebAuthnAutofill: async () => false };
});

const DOORS = { signup: false, recovery: false, malafatSignIn: false, barmajiyatSignIn: true, signInCode: false, starterPlan: false, openSignup: false, deviceSignupCaptcha: false, supportAsk: false };
const routes = (extra: Parameters<typeof stubApi>[0] = {}) => ({ ...emptyProfileRoutes(), 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), 'GET /v1/self-service': () => ok(DOORS), ...extra });
const CHALLENGE = { challengeId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', publicKey: { challenge: 'abc', rpId: 'localhost', allowCredentials: [] } };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('__PASSKEY_RP_ID__', 'localhost');
  door.usable.mockReset().mockResolvedValue(true);
  door.signIn.mockReset();
  browser.startAuthentication.mockReset().mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
});
afterEach(() => vi.unstubAllGlobals());

const passkeyLink = () => screen.findByRole('button', { name: 'Passkey' });

describe('the Passkey link, in place', () => {
  it('signs in through the return road with the ID token the ceremony gave', async () => {
    door.signIn.mockResolvedValue({ kind: 'ok', idToken: 'barmajiyat.id.token' });
    let signedIn = false;
    const api = stubApi(routes({ 'POST /v1/auth/identity': () => ((signedIn = true), ok({ state: 'signed_in', me: me() })), 'GET /v1/me': () => (signedIn ? ok(me()) : fail(401, 'UNAUTHENTICATED')) }));
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/auth/identity')).toHaveLength(1));
    expect(api.calls.find((c) => c.url.pathname === '/v1/auth/identity')!.body).toEqual({ idToken: 'barmajiyat.id.token', client: 'web' });
  });

  it('says nothing on a cancel, and offers the older MTB3A passkey in one line', async () => {
    door.signIn.mockResolvedValue({ kind: 'cancelled' });
    stubApi(routes());
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    expect(await screen.findByRole('button', { name: 'Try your older MTB3A passkey' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('runs the older passkey from that line', async () => {
    door.signIn.mockResolvedValue({ kind: 'cancelled' });
    const api = stubApi(routes({ 'POST /v1/passkey-challenges': () => ok(CHALLENGE, 201) }));
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    await user.click(await screen.findByRole('button', { name: 'Try your older MTB3A passkey' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/passkey-challenges')).toBe(true));
  });

  it('puts the focus on email after two cancels in a row', async () => {
    door.signIn.mockResolvedValue({ kind: 'cancelled' });
    stubApi(routes());
    const { user } = renderPortal('/sign-in');
    const email = await screen.findByLabelText('Email');
    await user.click(await passkeyLink());
    await screen.findByRole('button', { name: 'Try your older MTB3A passkey' });
    (document.activeElement as HTMLElement | null)?.blur();
    await user.click(screen.getByRole('button', { name: 'Passkey' }));
    await waitFor(() => expect(email).toHaveFocus());
    expect(door.signIn).toHaveBeenCalledTimes(2);
  });

  it('goes to the Barmajiyat page when the browser refuses the origin', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'https://portal.example.test' });
    door.signIn.mockResolvedValue({ kind: 'unsupported' });
    stubApi(routes());
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    expect(new URL(assign.mock.calls[0]![0] as string).origin).toBe('https://id.brmajiyat.com');
  });

  it('shows one line when the service refused the passkey, another when it is unreachable', async () => {
    door.signIn.mockResolvedValueOnce({ kind: 'failed', code: 'PASSKEY_REFUSED' });
    stubApi(routes());
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    expect(await screen.findByRole('alert')).toHaveTextContent(/passkey/i);
    door.signIn.mockResolvedValueOnce({ kind: 'failed', code: 'NETWORK' });
    await user.click(screen.getByRole('button', { name: 'Passkey' }));
    await waitFor(() => expect(screen.getByRole('alert')).not.toHaveTextContent(/passkey was not accepted|not accepted/i));
  });
});

describe('where it cannot run in place', () => {
  it('keeps the older meaning: the link runs the older passkey', async () => {
    door.usable.mockResolvedValue(false);
    const api = stubApi(routes({ 'POST /v1/passkey-challenges': () => ok(CHALLENGE, 201) }));
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/passkey-challenges')).toBe(true));
    expect(door.signIn).not.toHaveBeenCalled();
  });
});

/** BAR-77: the kill switch, and what the portal reports when the ceremony does not finish. */
const CEREMONY = '/v1/auth/identity/passkey-ceremony';
const reportsOf = (api: ReturnType<typeof stubApi>) => api.calls.filter((c) => c.url.pathname === CEREMONY).map((c) => c.body);

describe('the kill switch (BAR-77)', () => {
  it('hides the Passkey link when the passkey service says the door is off, and keeps the other ways', async () => {
    stubApi(routes({ 'GET /v1/self-service': () => ok({ ...DOORS, barmajiyatPasskeyDoor: false }) }));
    renderPortal('/sign-in');
    expect(await screen.findByRole('button', { name: /Continue with Barmajiyat/ })).toBeInTheDocument();
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Passkey' })).toBeNull();
  });

  it('shows the link when the switch is on or absent', async () => {
    stubApi(routes({ 'GET /v1/self-service': () => ok({ ...DOORS, barmajiyatPasskeyDoor: true }) }));
    renderPortal('/sign-in');
    expect(await passkeyLink()).toBeInTheDocument();
  });
});

describe('what the portal reports (BAR-77)', () => {
  it('reports a cancel, with nothing else', async () => {
    door.signIn.mockResolvedValue({ kind: 'cancelled' });
    const api = stubApi(routes({ [`POST ${CEREMONY}`]: () => ok(null, 204) }));
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    await waitFor(() => expect(reportsOf(api)).toEqual([{ outcome: 'cancelled' }]));
  });

  it('reports a failure by reason: refused and network', async () => {
    door.signIn.mockResolvedValueOnce({ kind: 'failed', code: 'PASSKEY_REFUSED' }).mockResolvedValueOnce({ kind: 'failed', code: 'NETWORK' });
    const api = stubApi(routes({ [`POST ${CEREMONY}`]: () => ok(null, 204) }));
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    await waitFor(() => expect(reportsOf(api)).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Passkey' }));
    await waitFor(() => expect(reportsOf(api)).toEqual([{ outcome: 'failed', reason: 'refused' }, { outcome: 'failed', reason: 'network' }]));
  });

  it('reports the fallbacks: the Barmajiyat page, and the older MTB3A passkey', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'https://portal.example.test' });
    door.signIn.mockResolvedValueOnce({ kind: 'unsupported' });
    const api = stubApi(routes({ [`POST ${CEREMONY}`]: () => ok(null, 204), 'POST /v1/passkey-challenges': () => ok(CHALLENGE, 201) }));
    const first = renderPortal('/sign-in');
    await first.user.click(await passkeyLink());
    await waitFor(() => expect(reportsOf(api)).toEqual([{ outcome: 'fallback_used', reason: 'related_origins' }]));
    first.unmount();
    door.signIn.mockResolvedValueOnce({ kind: 'cancelled' });
    const second = renderPortal('/sign-in');
    await second.user.click(await passkeyLink());
    await second.user.click(await screen.findByRole('button', { name: 'Try your older MTB3A passkey' }));
    await waitFor(() => expect(reportsOf(api)).toContainEqual({ outcome: 'fallback_used', reason: 'older_passkey' }));
  });

  it('a report that fails changes nothing for the person', async () => {
    door.signIn.mockResolvedValue({ kind: 'cancelled' });
    stubApi(routes({ [`POST ${CEREMONY}`]: () => fail(500, 'INTERNAL') }));
    const { user } = renderPortal('/sign-in');
    await user.click(await passkeyLink());
    expect(await screen.findByRole('button', { name: 'Try your older MTB3A passkey' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
