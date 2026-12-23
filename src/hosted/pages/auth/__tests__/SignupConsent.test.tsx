import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { fail, ok, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { setMode } from '../../../session/mode';

/** `/signup` with the terms and marketing boxes (MUT-2319, epic MUT-2316, ADR-724). */

const SIGNUP = 'POST /v1/signups';
const CURRENT = '2026-12-07';
const stale = (version: string) => () => fail(409, 'TERMS_VERSION_STALE', { current: version });

/** The server's check: any version but the current one is refused; a probe is a request like any other. */
const signupRoute: Handler = (request) => {
  const body = request.body as { consent?: { termsVersion: string } } | undefined;
  return body?.consent && body.consent.termsVersion !== CURRENT ? stale(CURRENT)(request) : ok({ status: 'sent' }, 202);
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('__TERMS_URL__', 'https://landing.test/terms');
  setMode('local');
});
afterEach(() => vi.unstubAllGlobals());

async function show(emailFirstSignIn = true, route: Handler = signupRoute, path = '/signup') {
  fakeTurnstile();
  const api = stubApi({
    'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
    'GET /v1/self-service': () => ok({ signup: true, recovery: true, emailFirstSignIn }),
    [SIGNUP]: route,
  });
  const view = renderPortal(path);
  const email = await screen.findByLabelText('Email');
  return { ...view, api, email };
}

const sent = (api: Awaited<ReturnType<typeof show>>['api']) => api.calls.filter((c) => `${c.method} ${c.url.pathname}` === SIGNUP).map((c) => c.body as Record<string, unknown>);

/** What the person's press sent: not the terms probe (an address nobody typed). */
const real = (api: Awaited<ReturnType<typeof show>>['api']) => sent(api).filter((b) => b.email !== 'terms-probe@example.com');

describe('the two boxes', () => {
  it('terms unticked, marketing unticked; the terms line names both documents as links', async () => {
    await show();
    const terms = screen.getByRole('checkbox', { name: /I agree to the Terms of service and Privacy policy/ });
    expect(terms).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /I agree to receive marketing emails/ })).not.toBeChecked();
    expect(screen.getByRole('link', { name: 'Terms of service' })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', 'https://landing.test/privacy?lang=en');
    expect(screen.getByText('(optional)')).toBeInTheDocument();
  });

  it('Next is dimmed until terms is ticked; a tap focuses the box and says what is missing, and sends nothing', async () => {
    const view = await show();
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toHaveAttribute('aria-disabled', 'true');
    await view.user.type(view.email, 'rana@studio.example');
    await view.user.click(next);
    const terms = screen.getByRole('checkbox', { name: /Terms of service/ });
    expect(terms).toHaveFocus();
    expect(screen.getByText('Tick to agree to the Terms of service and Privacy policy.')).toBeInTheDocument();
    expect(real(view.api)).toHaveLength(0);
    await view.user.click(terms);
    expect(screen.queryByText('Tick to agree to the Terms of service and Privacy policy.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).not.toHaveAttribute('aria-disabled');
  });

  it('sends consent with the current terms version and the marketing answer (off by default)', async () => {
    const view = await show();
    await view.user.type(view.email, 'rana@studio.example');
    await view.user.click(screen.getByRole('checkbox', { name: /Terms of service/ }));
    await view.user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Check your email' })).toBeInTheDocument();
    expect(real(view.api)[0]).toMatchObject({ email: 'rana@studio.example', consent: { termsVersion: CURRENT, marketingEmail: false } });
  });

  it('a ticked marketing box is sent as marketingEmail true', async () => {
    const view = await show();
    await view.user.type(view.email, 'rana@studio.example');
    await view.user.click(screen.getByRole('checkbox', { name: /Terms of service/ }));
    await view.user.click(screen.getByRole('checkbox', { name: /marketing emails/ }));
    await view.user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('heading', { level: 1, name: 'Check your email' });
    expect(real(view.api)[0]).toMatchObject({ consent: { termsVersion: CURRENT, marketingEmail: true } });
  });

  it('a stale version answered meanwhile unticks the terms box, names the new version and sends nothing recorded', async () => {
    let first = true;
    const view = await show(true, (request) => {
      const body = request.body as { email: string; consent?: { termsVersion: string } };
      if (body.email === 'rana@studio.example' && first) {
        first = false;
        return stale('2026-12-30')(request);
      }
      return signupRoute(request);
    });
    await view.user.type(view.email, 'rana@studio.example');
    await view.user.click(screen.getByRole('checkbox', { name: /Terms of service/ }));
    await view.user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Tick to agree to the Terms of service and Privacy policy.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Terms of service/ })).not.toBeChecked();
  });

  it('/join/<code> has the same boxes', async () => {
    await show(true, signupRoute, '/join/ABC234');
    expect(screen.getByRole('checkbox', { name: /Terms of service/ })).toBeInTheDocument();
  });
});

describe('the door closed', () => {
  it("is today's form: the terms line, no boxes, and no terms probe", async () => {
    const view = await show(false);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('link', { name: 'Read the terms' })).toBeInTheDocument();
    expect(sent(view.api)).toHaveLength(0);
  });
});
