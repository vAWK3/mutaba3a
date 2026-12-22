import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { emptyProfileRoutes, fail, me, ok, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-2378 (epic MUT-2316): the one more marketing-email ask on a sign-up link, between the sign-up (and its passkey
 * offer) and the first setup step, only while Me says it is due. A tap never waits for the save.
 */
const webauthn = vi.hoisted(() => ({ on: false }));
vi.mock('../../../passkeys/webauthn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../passkeys/webauthn')>()),
  passkeySupport: () => webauthn.on,
}));

const TOKEN = 'k'.repeat(43);
const EMAIL = 'nour@firm.ps';
const PASSWORD = 'a long enough passphrase';
const ASK = 'POST /v1/me/marketing-email-ask';
const TITLE = 'Don’t miss our news and offers';
const FAILED = 'Couldn’t save. Turn on Product news in Settings.';

const link = (purpose: 'SIGNUP' | 'RESET' = 'SIGNUP', locale: 'en' | 'ar' = 'en') => () =>
  ok({ state: 'valid', email: EMAIL, locale, purpose, expiresAt: '2026-10-19T09:00:00.000Z', termsVersion: '2026-10-19' });

function open({ due = true, routes = {}, check = link(), locale = 'en' }: { due?: boolean; routes?: Record<string, Handler>; check?: Handler; locale?: 'en' | 'ar' } = {}) {
  let signedIn = false;
  const account = () => ({
    ...me(),
    ...(due ? { marketingEmailAsk: { due: true as const } } : {}),
    user: { ...me().user, locale, passkeyPrompt: webauthn.on ? { due: true, notNowCount: 0, hiddenUntil: null } : null },
  });
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => (signedIn ? ok(account()) : fail(401, 'UNAUTHENTICATED')),
    'POST /v1/account-setup/check': check,
    'POST /v1/account-setup': () => ok({ email: EMAIL }),
    'POST /v1/sessions': () => {
      signedIn = true;
      return ok(account());
    },
    'POST /v1/me/prompts/passkey/answer': () => ok({ timesShown: 1, hiddenUntil: null, lastAnswer: 'not-now', stoppedAt: null, due: false }),
    [ASK]: () => ok({ marketingEmail: false }),
    ...routes,
  });
  return { api, ...renderPortal(`/setup#${TOKEN}`) };
}

type View = ReturnType<typeof open>;
const steps = (api: View['api']) => api.calls.filter((c) => `${c.method} ${c.url.pathname}` === ASK).map((c) => (c.body as { step: string }).step);

async function signUp(user: View['user'], choice = 'For a business', submit = 'Create account') {
  if (choice) await user.click(await screen.findByRole('button', { name: choice }));
  await user.type(await screen.findByLabelText('New password'), PASSWORD);
  await user.click(screen.getByRole('checkbox', { name: /terms of service/ }));
  await user.click(screen.getByRole('button', { name: submit }));
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  webauthn.on = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the marketing ask after sign-up (MUT-2378)', () => {
  it('shows its title (focused), the two rows, the address and two buttons, and reports shown once', async () => {
    const { user, api, container } = open();
    await signUp(user);
    const title = await screen.findByRole('heading', { level: 1, name: TITLE });
    await waitFor(() => expect(title).toHaveFocus());
    expect(screen.getByText('New features, once a month')).toBeInTheDocument();
    expect(screen.getByText('Offers on plans')).toBeInTheDocument();
    expect(container.querySelector('.hp-signup-ask-to')).toHaveTextContent(`Marketing emails to ${EMAIL}`);
    expect(container.querySelector('[data-scene="marketing-ask-tall"]')).not.toBeNull();
    expect(container.querySelector('[data-scene="marketing-ask"]')).not.toBeNull();
    const yes = screen.getByRole('button', { name: 'Yes, email me' });
    const no = screen.getByRole('button', { name: 'No thanks' });
    expect(yes.className).toBe(no.className);
    await waitFor(() => expect(steps(api)).toEqual(['shown']));
  });

  it.each([
    ['For a business', 'Yes, email me', 'accept', 'Your business'],
    ['For my own expenses', 'No thanks', 'decline', null],
  ])('%s: %s takes one tap, sends %s and goes on', async (choice, button, step, heading) => {
    const { user, api, container } = open();
    await signUp(user, choice);
    await user.click(await screen.findByRole('button', { name: button }));
    if (heading) expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    else await waitFor(() => expect(container.querySelector('.hp-signup-scan')).not.toBeNull());
    await waitFor(() => expect(steps(api)).toEqual(['shown', step]));
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('comes after the passkey offer', async () => {
    webauthn.on = true;
    const { user, api } = open();
    await signUp(user);
    const notNow = await screen.findByRole('button', { name: 'Not now' });
    expect(screen.queryByRole('heading', { name: TITLE })).toBeNull();
    expect(steps(api)).toEqual([]);
    await user.click(notNow);
    expect(await screen.findByRole('heading', { name: TITLE })).toBeInTheDocument();
  });

  it('is not shown when Me does not say it is due', async () => {
    const { user, api } = open({ due: false });
    await signUp(user);
    expect(await screen.findByRole('heading', { name: 'Your business' })).toBeInTheDocument();
    expect(steps(api)).toEqual([]);
  });

  it('is not shown on a password recovery', async () => {
    const { user, api, router } = open({ check: link('RESET') });
    await signUp(user, '', 'Save and sign in');
    await waitFor(() => expect(router.state.location.pathname).not.toBe('/setup'));
    expect(screen.queryByRole('heading', { name: TITLE })).toBeNull();
    expect(steps(api)).toEqual([]);
  });

  it('a yes that fails twice says so on the next screen; the page went on at once', async () => {
    const { user, api } = open({ routes: { [ASK]: (req) => ((req.body as { step: string }).step === 'shown' ? ok({ marketingEmail: false }) : fail(500, 'INTERNAL')) } });
    await signUp(user);
    await user.click(await screen.findByRole('button', { name: 'Yes, email me' }));
    expect(await screen.findByRole('heading', { name: 'Your business' })).toBeInTheDocument();
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(steps(api)).toEqual(['shown', 'accept', 'accept']);
  });

  it('a save that never answers does not hold the page', async () => {
    const { user } = open({ routes: { [ASK]: () => new Promise<never>(() => undefined) } });
    await signUp(user);
    await user.click(await screen.findByRole('button', { name: 'Yes, email me' }));
    expect(await screen.findByRole('heading', { name: 'Your business' })).toBeInTheDocument();
  });

  it('reads in Arabic, right to left, with the drawing for that direction', async () => {
    localStorage.clear();
    const { user, container } = open({ check: link('SIGNUP', 'ar'), locale: 'ar' });
    await user.click(await screen.findByRole('button', { name: 'لعمل تجاري' }));
    await user.type(await screen.findByLabelText('كلمة المرور الجديدة'), PASSWORD);
    await user.click(screen.getByRole('checkbox'));
    await user.click(container.querySelector('button[type="submit"]')!);
    expect(await screen.findByRole('heading', { name: 'لا تفوّت جديد متابعة وعروضه' })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(container.querySelector('[data-scene-art="marketing-ask-rtl"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'نعم، أرسلوها إليّ' })).toBeInTheDocument();
  });
});
