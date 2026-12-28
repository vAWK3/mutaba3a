import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../../__tests__/harness';
import { consentNavigation } from '../consentSearch';

/**
 * MUT-434: `/connect/approve` — who is asking and what it may do, Allow/Deny sending the browser to the agent (AC1),
 * the refusal without agent_access (AC2), answered or expired requests (Q2), and /oauth/authorize's page errors (D1).
 */
const REQUEST_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PATH = `/v1/oauth/requests/${REQUEST_ID}`;
const CODE_REDIRECT = 'https://claude.ai/api/mcp/auth_callback?code=mac_x&state=st&iss=https%3A%2F%2Fapp.example.test';
const DENY_REDIRECT = 'https://claude.ai/api/mcp/auth_callback?error=access_denied&state=st&iss=https%3A%2F%2Fapp.example.test';

function request(overrides: Record<string, unknown> = {}) {
  return { id: REQUEST_ID, client: { name: 'Claude', kind: 'DCR', partner: null, trust: 'VERIFIED', redirectHost: 'claude.ai' }, scopes: ['read', 'write'], expiresAt: '2026-10-25T10:30:00.000Z', agentAccess: true, ...overrides };
}

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile()])),
    ...emptyProfileRoutes(),
    [`GET ${PATH}`]: () => ok(request()),
    [`POST ${PATH}/decision`]: (req) => ok({ redirectTo: req.body?.decision === 'approve' ? CODE_REDIRECT : DENY_REDIRECT }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}
const calls = (all: StubRequest[], method: string, path: string) => all.filter((c) => c.method === method && c.url.pathname === path);

afterEach(() => vi.restoreAllMocks());

describe('consent page (MUT-434)', () => {
  it('shows who is asking, how far it is trusted and what it may do', async () => {
    portal(`/connect/approve?request=${REQUEST_ID}`);
    expect(await screen.findByRole('heading', { name: 'Connect an app' })).toBeInTheDocument();
    expect(screen.getByText('Claude')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('This is Claude, by Anthropic.')).toBeInTheDocument();
    expect(screen.getByText('Sees your profiles, customers, categories, suppliers and expenses')).toBeInTheDocument();
    expect(screen.getByText('Adds expenses to review')).toBeInTheDocument();
    expect(screen.queryByText(/approve them in the chat/)).toBeNull();
  });

  it('Allow sends the browser to the agent with its code (AC1)', async () => {
    const assign = vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
    const { user, api } = portal(`/connect/approve?request=${REQUEST_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(CODE_REDIRECT));
    expect(calls(api.calls, 'POST', `${PATH}/decision`).map((c) => c.body)).toEqual([{ decision: 'approve', scopes: ['read', 'write'] }]);
  });

  it('Deny sends access_denied back, and both buttons lock while deciding', async () => {
    const assign = vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
    const { user } = portal(`/connect/approve?request=${REQUEST_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(DENY_REDIRECT));
    expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
  });

  it('MUT-2237: Claude starts on Can read and add, and Can read narrows the grant to read only', async () => {
    vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
    const { user, api } = portal(`/connect/approve?request=${REQUEST_ID}`);
    expect(await screen.findByRole('radiogroup', { name: 'Access' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Can read and add/ })).toBeChecked();
    expect(screen.queryByText('Did you start this connection?')).toBeNull();
    await user.click(screen.getByRole('radio', { name: /^Can read(?! and add)/ }));
    await user.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(calls(api.calls, 'POST', `${PATH}/decision`)).toHaveLength(1));
    expect(calls(api.calls, 'POST', `${PATH}/decision`)[0]?.body).toEqual({ decision: 'approve', scopes: ['read'] });
  });

  it('MUT-2237: an app on this computer has no extra step, starts on Can read and add, and never sends acknowledgeUnverified', async () => {
    vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
    const { user, api } = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: () => ok(request({ client: { name: 'Claude Code', kind: 'DCR', partner: null, trust: 'LOOPBACK', redirectHost: '127.0.0.1' } })) });
    expect(await screen.findByText('This is an app on your own computer, such as Claude Code.')).toBeInTheDocument();
    expect(screen.queryByText('Did you start this connection?')).toBeNull();
    expect(screen.getByRole('radio', { name: /Can read and add/ })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(calls(api.calls, 'POST', `${PATH}/decision`)).toHaveLength(1));
    expect(calls(api.calls, 'POST', `${PATH}/decision`)[0]?.body).toEqual({ decision: 'approve', scopes: ['read', 'write'] });
  });

  it('MUT-2237: an app that asks only to read shows the read line, with no choice', async () => {
    portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: () => ok(request({ scopes: ['read'] })) });
    expect(await screen.findByText('Sees your profiles, customers, categories, suppliers and expenses')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Access' })).toBeNull();
  });

  describe('an unverified app (MUT-2237, wireframe B)', () => {
    const unverified = () => ok(request({ client: { name: 'Expense Helper', kind: 'DCR', partner: null, trust: 'UNVERIFIED', redirectHost: 'evil.example' } }));

    it('opens on its own step: the warning, where it sends you, and one question; no Allow yet', async () => {
      portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: unverified });
      expect(await screen.findByRole('heading', { name: 'Unverified app' })).toBeInTheDocument();
      expect(screen.getByText('We couldn’t verify this app.')).toBeInTheDocument();
      expect(screen.getByText(/Sends you back to/)).toHaveTextContent(/Sends you back to \u2068?evil\.example/);
      expect(screen.getByText('Expense Helper')).toHaveAttribute('dir', 'auto');
      expect(screen.getByText('Did you start this connection?')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
    });

    it('No, cancel denies', async () => {
      const assign = vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
      const { user, api } = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: unverified });
      await user.click(await screen.findByRole('button', { name: 'No, cancel' }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith(DENY_REDIRECT));
      expect(calls(api.calls, 'POST', `${PATH}/decision`).map((c) => c.body)).toEqual([{ decision: 'deny' }]);
    });

    it('Yes, next shows the consent card, still marked unverified, starting on Can read; Allow acknowledges', async () => {
      const assign = vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
      const { user, api } = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: unverified });
      await user.click(await screen.findByRole('button', { name: 'Yes, next' }));
      expect(await screen.findByRole('heading', { name: 'Connect an app' })).toBeInTheDocument();
      expect(screen.getByText('Unverified app')).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /^Can read(?! and add)/ })).toBeChecked();
      await user.click(screen.getByRole('button', { name: 'Allow' }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith(CODE_REDIRECT));
      expect(calls(api.calls, 'POST', `${PATH}/decision`).map((c) => c.body)).toEqual([{ decision: 'approve', scopes: ['read'], acknowledgeUnverified: true }]);
    });

    it('can still choose Can read and add after the step', async () => {
      vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
      const { user, api } = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: unverified });
      await user.click(await screen.findByRole('button', { name: 'Yes, next' }));
      await user.click(await screen.findByRole('radio', { name: /Can read and add/ }));
      await user.click(screen.getByRole('button', { name: 'Allow' }));
      await waitFor(() => expect(calls(api.calls, 'POST', `${PATH}/decision`)).toHaveLength(1));
      expect(calls(api.calls, 'POST', `${PATH}/decision`)[0]?.body).toEqual({ decision: 'approve', scopes: ['read', 'write'], acknowledgeUnverified: true });
    });

    it('Deny on the second step never acknowledges', async () => {
      vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
      const { user, api } = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: unverified });
      await user.click(await screen.findByRole('button', { name: 'Yes, next' }));
      await user.click(await screen.findByRole('button', { name: 'Deny' }));
      await waitFor(() => expect(calls(api.calls, 'POST', `${PATH}/decision`)).toHaveLength(1));
      expect(calls(api.calls, 'POST', `${PATH}/decision`)[0]?.body).toEqual({ decision: 'deny' });
    });

    it('an app MTB3A registered itself (Malafat) skips the step even on an unverified address', async () => {
      portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: () => ok(request({ client: { name: 'Malafat', kind: 'CONFIDENTIAL', partner: 'MALAFAT', trust: 'UNVERIFIED', redirectHost: 'malafat.example' } })) });
      expect(await screen.findByRole('heading', { name: 'Connect an app' })).toBeInTheDocument();
      expect(screen.queryByText('Did you start this connection?')).toBeNull();
    });
  });

  it('shows Malafat’s logo only for the app MTB3A registered, never for one that only uses the name', async () => {
    const client = { name: 'Malafat', kind: 'CONFIDENTIAL', partner: 'MALAFAT', trust: 'UNVERIFIED', redirectHost: 'malafat.example' };
    const real = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: () => ok(request({ client })) });
    await screen.findByRole('heading', { name: 'Connect an app' });
    expect(real.container.querySelector('.hp-grant-who .hp-malafat-mark-light')).toHaveAttribute('src', '/brand/malafat-mark.svg');
    real.unmount();
    const fake = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: () => ok(request({ client: { ...client, kind: 'DCR', partner: null, trust: 'LOOPBACK' } })) });
    await screen.findByRole('heading', { name: 'Connect an app' });
    expect(fake.container.querySelector('.hp-grant-who img')).toBeNull();
  });

  it('with Claude off for the account refuses plainly, and Back to Claude denies (AC2)', async () => {
    const assign = vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
    const { user, api } = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: () => ok(request({ agentAccess: false })) });
    expect(await screen.findByRole('heading', { name: 'Connecting Claude is off for your account.' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back to Claude' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(DENY_REDIRECT));
    expect(calls(api.calls, 'POST', `${PATH}/decision`).map((c) => c.body)).toEqual([{ decision: 'deny' }]);
  });

  it('Open Account goes to Connect Claude in Settings (MUT-1158)', async () => {
    const { user, router } = portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: () => ok(request({ agentAccess: false })) });
    await user.click(await screen.findByRole('button', { name: 'Open Account' }));
    await waitFor(() => expect(locationOf(router)).toMatch(/^\/(p\/[^/]+\/)?settings\/security\?connectClaude=true$/));
  });

  it('an answered or expired request says to start again', async () => {
    portal(`/connect/approve?request=${REQUEST_ID}`, { [`GET ${PATH}`]: () => fail(404, 'NOT_FOUND') });
    expect(await screen.findByText('This request has expired or was already answered.')).toBeInTheDocument();
    expect(screen.getByText('Go back to your app and start connecting again.')).toBeInTheDocument();
  });

  it('a 409 on a second click re-reads the request and shows it is gone (Q2)', async () => {
    let answered = false;
    const { user } = portal(`/connect/approve?request=${REQUEST_ID}`, {
      [`GET ${PATH}`]: () => (answered ? fail(404, 'NOT_FOUND') : ok(request())),
      [`POST ${PATH}/decision`]: () => {
        answered = true;
        return fail(409, 'CONFLICT', { reason: 'REQUEST_GONE' });
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Allow' }));
    expect(await screen.findByText('This request has expired or was already answered.')).toBeInTheDocument();
  });

  it.each([
    ['invalid_client', 'This app isn’t registered correctly with MTB3A.'],
    ['invalid_redirect_uri', 'This app asked to send you somewhere it didn’t register.'],
    ['something_else', 'Something went wrong with this request.'],
  ])('shows /oauth/authorize’s %s error on the page, never redirecting', async (code, text) => {
    portal(`/connect/approve?error=${code}`);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('back from sign-in, a next carrying ?request= lands on the consent page with the request intact', async () => {
    const { router } = portal(`/sign-in?next=${encodeURIComponent(`/connect/approve?request=${REQUEST_ID}`)}`);
    expect(await screen.findByRole('heading', { name: 'Connect an app' })).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/connect/approve?request=${REQUEST_ID}`);
  });

  it('signed out, goes to sign-in and keeps the request in next', async () => {
    const { router } = portal(`/connect/approve?request=${REQUEST_ID}`, { 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    await waitFor(() => expect(locationOf(router)).toMatch(/^\/sign-in\?next=/));
    const next = new URL(locationOf(router), 'http://portal.test').searchParams.get('next');
    expect(next).toBe(`/connect/approve?request=${REQUEST_ID}`);
  });
});
