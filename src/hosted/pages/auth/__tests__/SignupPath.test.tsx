import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** Only B1 turns WebAuthn on: every other signup goes straight from sign-in to its path. */
const webauthn = vi.hoisted(() => ({ on: false }));
vi.mock('../../../passkeys/webauthn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../passkeys/webauthn')>()),
  passkeySupport: () => webauthn.on,
}));

/** MUT-788: the signup choice on `/setup` (before the password), the business path and the private path's scan tour. */

const TOKEN = 'k'.repeat(43);
const EMAIL = 'nour@firm.ps';
const PASSWORD = 'a long enough passphrase';
const CHECK = 'POST /v1/account-setup/check';
const REDEEM = 'POST /v1/account-setup';
const SIGN_IN = 'POST /v1/sessions';
const CREATE_PROFILE = 'POST /v1/profiles';
const TERMS_VERSION = '2026-10-19';

const signupLink = () => ({ state: 'valid', email: EMAIL, locale: 'en', purpose: 'SIGNUP', expiresAt: '2026-10-19T09:00:00.000Z', termsVersion: TERMS_VERSION });
const setupLink = () => ({ ...signupLink(), purpose: 'SETUP' });
const ok200 = (body: unknown) => () => ok(body);

function routes(extra: Record<string, Handler> = {}): Record<string, Handler> {
  // As the server: signed out GET /v1/me is 401; once signed in, it answers the account the sign-in answered.
  let signedIn: unknown = null;
  const signIn: Handler = extra[SIGN_IN] ?? (() => ok(me()));
  return {
    ...emptyProfileRoutes(),
    'GET /v1/me': () => (signedIn ? ok(signedIn) : fail(401, 'UNAUTHENTICATED')),
    [CHECK]: ok200(signupLink()),
    [REDEEM]: () => ok({ email: EMAIL }),
    ...extra,
    [SIGN_IN]: async (req) => {
      const res = await signIn(req);
      if (res.ok) signedIn = await res.clone().json();
      return res;
    },
    ...(extra['GET /v1/me'] ? { 'GET /v1/me': extra['GET /v1/me'] } : {}),
  };
}

const redeems = (api: { calls: Array<{ method: string; url: URL; body: unknown }> }) => api.calls.filter((c) => `${c.method} ${c.url.pathname}` === REDEEM);

async function chooseTile(user: ReturnType<typeof renderPortal>['user'], name: 'For a business' | 'For my own expenses') {
  await user.click(await screen.findByRole('button', { name }));
}

/** The password step is shown (after a tile). */
async function passwordStep(user: ReturnType<typeof renderPortal>['user']) {
  const password = await screen.findByLabelText('New password');
  await user.type(password, PASSWORD);
  await user.click(screen.getByRole('checkbox', { name: /terms of service/ }));
  await user.click(screen.getByRole('button', { name: 'Create account' }));
}

async function openSignup(extra: Record<string, Handler> = {}) {
  const api = stubApi(routes(extra));
  const view = renderPortal(`/setup#${TOKEN}`);
  return { ...view, api };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the choice before the password (A)', () => {
  it('A1 a signup link shows "What will you track?" with two tiles and no password field', async () => {
    await openSignup();
    expect(await screen.findByRole('heading', { level: 1, name: 'What will you track?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'For a business' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'For my own expenses' })).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(screen.getByRole('button', { name: 'For a business' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'For my own expenses' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('A2 a setup link never shows the choice; its password step is unchanged', async () => {
    stubApi(routes({ [CHECK]: ok200(setupLink()) }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'For a business' })).toBeNull();
  });

  it('A3 no tile, no password step: the choice is required', async () => {
    await openSignup();
    await screen.findByRole('heading', { name: 'What will you track?' });
    expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
    expect(screen.queryByLabelText('New password')).toBeNull();
  });

  it('A4 choosing "For a business" shows the password step "Finish creating your account"', async () => {
    const { user } = await openSignup();
    await chooseTile(user, 'For a business');
    expect(await screen.findByRole('heading', { name: 'Finish creating your account' })).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
  });

  it('A5 the redeem for a business choice carries business: true, ILS and the browser time zone, and no display name', async () => {
    const { user, api } = await openSignup({ [SIGN_IN]: () => fail(401, 'UNAUTHENTICATED') });
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    await waitFor(() => expect(redeems(api)).toHaveLength(1));
    const body = redeems(api)[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({ business: true, defaultCurrency: 'ILS', timezone: expect.any(String) });
    expect(body).not.toHaveProperty('displayName');
  });

  it('A6 choosing "For my own expenses" sends business: false', async () => {
    const { user, api } = await openSignup({ [SIGN_IN]: () => fail(401, 'UNAUTHENTICATED') });
    await chooseTile(user, 'For my own expenses');
    await passwordStep(user);
    await waitFor(() => expect(redeems(api)).toHaveLength(1));
    expect(redeems(api)[0]!.body).toMatchObject({ business: false });
  });

  it('A7 the password step has no name, currency or time-zone fields', async () => {
    const { user } = await openSignup();
    await chooseTile(user, 'For a business');
    await screen.findByLabelText('New password');
    expect(screen.queryByLabelText('Your name (optional)')).toBeNull();
    expect(screen.queryByLabelText('Main currency')).toBeNull();
    expect(screen.queryByRole('combobox', { name: /time zone|timezone/i })).toBeNull();
  });
});

describe('the business path (B)', () => {
  it('B2 without a passkey offer, the business step "Your business" follows sign-in', async () => {
    const { user } = await openSignup();
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    expect(await screen.findByRole('heading', { name: 'Your business' })).toBeInTheDocument();
  });

  it('B3 Continue with the required fields empty shows each error and creates nothing', async () => {
    const { user, api } = await openSignup();
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    await user.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Enter the business name.')).toBeInTheDocument();
    expect(screen.getByText('Enter the address.')).toBeInTheDocument();
    expect(screen.getByText('Enter the city.')).toBeInTheDocument();
    expect(screen.getByText('Choose the country.')).toBeInTheDocument();
    expect(api.calls.filter((c) => `${c.method} ${c.url.pathname}` === CREATE_PROFILE)).toHaveLength(0);
  });

  it('B4 Continue with a name creates a BUSINESS profile in ILS and lands on its Home with the Get started card', async () => {
    const business = profile({ id: ORG_B, name: 'Nour Trading', type: 'BUSINESS', defaultCurrency: 'ILS' });
    const { user, api, router } = await openSignup({
      [SIGN_IN]: () => ok(me([profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' })])),
      [CREATE_PROFILE]: () => ok(business),
      'GET /v1/me': () => ok(me([profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' }), business])),
    });
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    await user.type(await screen.findByLabelText('Business name'), 'Nour Trading');
    await user.type(screen.getByLabelText('Address'), '12 Omar Street');
    await user.type(screen.getByLabelText('City'), 'Ramallah');
    await user.selectOptions(screen.getByLabelText('Country'), 'PS');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(api.calls.filter((c) => `${c.method} ${c.url.pathname}` === CREATE_PROFILE)).toHaveLength(1));
    const sent = api.calls.find((c) => `${c.method} ${c.url.pathname}` === CREATE_PROFILE)!.body as Record<string, unknown>;
    expect(sent).toMatchObject({
      name: 'Nour Trading',
      type: 'BUSINESS',
      defaultCurrency: 'ILS',
      timezone: expect.any(String),
      address: { line1: '12 Omar Street', city: 'Ramallah', country: 'PS' },
    });
    await waitFor(() => expect(locationOf(router)).toContain(`/p/${ORG_B}`));
    expect(locationOf(router)).not.toContain('getStarted');
  });

  it.each([true, false])('P17 (MUT-1296): the business screen has «I issue my invoices in another program», off by default; turned on: %s', async (turnOn) => {
    const business = profile({ id: ORG_B, name: 'Nour Trading', type: 'BUSINESS', defaultCurrency: 'ILS', issuesInvoicesElsewhere: turnOn });
    const { user, api } = await openSignup({
      [SIGN_IN]: () => ok(me([profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' })])),
      [CREATE_PROFILE]: () => ok(business),
      'GET /v1/me': () => ok(me([profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' }), business])),
    });
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    await user.type(await screen.findByLabelText('Business name'), 'Nour Trading');
    await user.type(screen.getByLabelText('Address'), '12 Omar Street');
    await user.type(screen.getByLabelText('City'), 'Ramallah');
    await user.selectOptions(screen.getByLabelText('Country'), 'PS');
    const toggle = screen.getByRole('switch', { name: 'I issue my invoices in another program' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    if (turnOn) await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(api.calls.filter((c) => `${c.method} ${c.url.pathname}` === CREATE_PROFILE)).toHaveLength(1));
    const sent = api.calls.find((c) => `${c.method} ${c.url.pathname}` === CREATE_PROFILE)!.body as Record<string, unknown>;
    if (turnOn) expect(sent).toMatchObject({ type: 'BUSINESS', issuesInvoicesElsewhere: true });
    else expect(sent).not.toHaveProperty('issuesInvoicesElsewhere');
  });

  it('B5 the currency defaults to ILS', async () => {
    const { user } = await openSignup();
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    expect(await screen.findByLabelText('Main currency')).toHaveValue('ILS');
  });

  it('B6 the country field offers the billing countries and starts empty; the postal code is optional', async () => {
    const { user } = await openSignup();
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    const country = await screen.findByLabelText('Country');
    expect(country).toHaveValue('');
    expect(screen.getAllByRole('option').length).toBeGreaterThan(10);
    expect(screen.getByLabelText('Postal code (optional)')).toBeInTheDocument();
  });

  it('B1 with a passkey offer, the passkey step comes before the business step', async () => {
    webauthn.on = true;
    const { user } = await openSignup({
      [SIGN_IN]: () => ok({ ...me(), user: { ...me().user, passkeyPrompt: { due: true, notNowCount: 0, hiddenUntil: null } } }),
    });
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    expect(await screen.findByRole('heading', { name: 'Create a passkey' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    // Not now waits for its answer (at most a session check), then the path starts.
    expect(await screen.findByRole('heading', { name: 'Your business' }, { timeout: 10000 })).toBeInTheDocument();
    webauthn.on = false;
  }, 15000);
});

describe('the private path (C)', () => {
  async function toPrivateScan(extra: Record<string, Handler> = {}) {
    const view = await openSignup(extra);
    await chooseTile(view.user, 'For my own expenses');
    await passwordStep(view.user);
    return view;
  }

  it('C1 after sign-in, scan 1 "Photograph a receipt" shows with Next', async () => {
    await toPrivateScan();
    expect(await screen.findByRole('heading', { name: 'Photograph a receipt' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('C2 Next walks scan 2 and scan 3', async () => {
    const { user } = await toPrivateScan();
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'The amount and date are read for you' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Every receipt lands in your month' })).toBeInTheDocument();
  });

  it('C3 scan 3 shows "12 scans a month" and "Scan a receipt" goes to capture', async () => {
    // Signed in from here on: capture is the signed-in app's route, so the session check answers.
    const { user, router } = await toPrivateScan({ 'GET /v1/me': () => ok(me()) });
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByText('12 scans a month')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Scan a receipt' }));
    // Capture is the first profile's expenses page (CaptureRedirect): the receipt drawer lives there.
    await waitFor(() => expect(locationOf(router)).toMatch(/\/p\/[0-9a-f-]{36}\/expenses/));
  });

  it('C4 Arabic uses the right-to-left scene for scan 2 and scan 3; English the neutral one', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    const user = (await openSignup({ [CHECK]: ok200({ ...signupLink(), locale: 'ar' }) })).user;
    await user.click(await screen.findByRole('button', { name: 'لمصاريفي الشخصية' }));
    await user.type(await screen.findByLabelText('كلمة المرور الجديدة'), PASSWORD);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'إنشاء الحساب' }));
    await user.click(await screen.findByRole('button', { name: 'التالي' }));
    expect(document.querySelector('[data-scene="signup-scan-2"]')).toHaveAttribute('data-dir', 'rtl');
    await user.click(screen.getByRole('button', { name: 'التالي' }));
    expect(document.querySelector('[data-scene="signup-scan-3"]')).toHaveAttribute('data-dir', 'rtl');
  });

  it('C5 three step dots, one active: the current scan screen', async () => {
    const { user, container } = await toPrivateScan();
    await screen.findByRole('heading', { name: 'Photograph a receipt' });
    const dots = () => [...container.querySelectorAll('[data-step-dot]')];
    expect(dots()).toHaveLength(3);
    expect(dots().map((d) => d.getAttribute('data-active'))).toEqual(['true', 'false', 'false']);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('heading', { name: 'The amount and date are read for you' });
    expect(dots().map((d) => d.getAttribute('data-active'))).toEqual(['false', 'true', 'false']);
  });
});

describe('a link already used or dead keeps its own copy', () => {
  it('a SIGNUP link that is used still shows its notice, not the choice', async () => {
    stubApi(routes({ [CHECK]: ok200({ state: 'used', purpose: 'SIGNUP' }) }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'This link has been used' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'For a business' })).toBeNull();
  });
});

describe('MUT-365: a plan chosen with the sign-up', () => {
  const chosen = { [CHECK]: ok200({ ...signupLink(), wantedPlan: { plan: 'business', period: 'year' } }) };

  it('the business path lands on the new business with Billing › Subscribe open on that plan and period', async () => {
    const business = profile({ id: ORG_B, name: 'Nour Trading', type: 'BUSINESS', defaultCurrency: 'ILS' });
    const { user, router } = await openSignup({
      ...chosen,
      [SIGN_IN]: () => ok(me([profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' })])),
      [CREATE_PROFILE]: () => ok(business),
      'GET /v1/me': () => ok(me([profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' }), business])),
    });
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    await user.type(await screen.findByLabelText('Business name'), 'Nour Trading');
    await user.type(screen.getByLabelText('Address'), '12 Omar Street');
    await user.type(screen.getByLabelText('City'), 'Ramallah');
    await user.selectOptions(screen.getByLabelText('Country'), 'PS');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => {
      const href = locationOf(router);
      expect(href).toContain(`/p/${ORG_B}`);
      expect(href).toContain('step=subscribe');
      expect(href).toContain('billingPlan=business');
      expect(href).toContain('billingInterval=year');
    });
  });

  it('the private path’s "Scan a receipt" opens Billing › Subscribe on the first profile instead of the camera', async () => {
    const api = stubApi(routes({ ...chosen, 'GET /v1/me': () => ok(me()) }));
    const view = renderPortal(`/setup#${TOKEN}`);
    await chooseTile(view.user, 'For my own expenses');
    await passwordStep(view.user);
    await view.user.click(await screen.findByRole('button', { name: 'Next' }));
    await view.user.click(await screen.findByRole('button', { name: 'Next' }));
    await view.user.click(await screen.findByRole('button', { name: 'Scan a receipt' }));
    await waitFor(() => {
      const href = locationOf(view.router);
      expect(href).toMatch(/\/p\/[0-9a-f-]{36}/);
      expect(href).toContain('billingPlan=business');
      expect(href).not.toContain('/expenses');
    });
    expect(api.calls.length).toBeGreaterThan(0);
  });
});

/** MUT-1647 approach (a): the AI reading agreement as the last step of both paths, while the start ask is due. */
describe('MUT-1647: the AI step at the end of signup (PT1-PT5)', () => {
  const START = { on: false, available: true, offer: false, ask: 'start', missedCount: 0, cap: null };
  const meWith = (receiptAi: unknown) => ({ ...me(), receiptAi }) as unknown as ReturnType<typeof me>;
  const consent = { id: 'receipt_ai', version: 2, answer: { version: 2, choice: 'yes', at: '2026-12-14T08:00:00.000Z' }, ask: false };
  const turnedOn = { ...START, on: true, ask: null };

  async function toScan3(extra: Record<string, Handler> = {}) {
    const view = await openSignup({ 'GET /v1/me': () => ok(meWith(START)), ...extra });
    await chooseTile(view.user, 'For my own expenses');
    await passwordStep(view.user);
    await view.user.click(await screen.findByRole('button', { name: 'Next' }));
    await view.user.click(await screen.findByRole('button', { name: 'Next' }));
    await view.user.click(await screen.findByRole('button', { name: 'Scan a receipt' }));
    return view;
  }

  it('PT1/PT2: after scan 3, the agreement shows (title, its three points, two buttons) before capture', async () => {
    await toScan3();
    expect(await screen.findByRole('heading', { name: 'Read receipts with AI?' })).toBeInTheDocument();
    expect(screen.getByTestId('signup-ai-step').querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Agree and turn on' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });

  it('PT3: Agree records the yes, turns reading on from onboarding (start), then goes to capture', async () => {
    const { user, api, router } = await toScan3({ 'PUT /v1/me/consents/receipt_ai': () => ok(consent), 'PUT /v1/me/receipt-ai': () => ok(turnedOn) });
    await user.click(await screen.findByRole('button', { name: 'Agree and turn on' }));
    await waitFor(() => expect(locationOf(router)).toMatch(/\/p\/[0-9a-f-]{36}\/expenses/));
    const paths = api.calls.map((c) => `${c.method} ${c.url.pathname}`);
    expect(paths.indexOf('PUT /v1/me/consents/receipt_ai')).toBeLessThan(paths.indexOf('PUT /v1/me/receipt-ai'));
    expect(api.calls.find((c) => c.url.pathname === '/v1/me/consents/receipt_ai')?.body).toMatchObject({ choice: 'yes', source: 'prompt', surface: 'portal' });
    expect(api.calls.find((c) => c.url.pathname === '/v1/me/receipt-ai')?.body).toEqual({ on: true, at: 'onboarding', approach: 'start' });
  });

  it('PT4: Not now spends the start ask and goes to capture; nothing is agreed', async () => {
    const { user, api, router } = await toScan3({ 'POST /v1/me/prompts/receiptAi/answer': () => ok({ timesShown: 1, hiddenUntil: null, lastAnswer: 'later', stoppedAt: null, due: true }) });
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(locationOf(router)).toMatch(/\/p\/[0-9a-f-]{36}\/expenses/));
    expect(api.calls.find((c) => c.url.pathname === '/v1/me/prompts/receiptAi/answer')?.body).toEqual({ answer: 'later', approach: 'start' });
    expect(api.calls.some((c) => c.url.pathname === '/v1/me/consents/receipt_ai' || c.url.pathname === '/v1/me/receipt-ai')).toBe(false);
  });

  it('PT5: a failed save says so and the path still goes on', async () => {
    const { user, router } = await toScan3({ 'PUT /v1/me/consents/receipt_ai': () => fail(500, 'INTERNAL') });
    await user.click(await screen.findByRole('button', { name: 'Agree and turn on' }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeInTheDocument();
    await waitFor(() => expect(locationOf(router)).toMatch(/\/p\/[0-9a-f-]{36}\/expenses/));
  });

  it('PT1: after the business step too, and not at all while the ask is not start', async () => {
    const business = profile({ id: ORG_B, name: 'Rana Studio', type: 'BUSINESS', defaultCurrency: 'ILS' });
    const { user } = await openSignup({
      [SIGN_IN]: () => ok(me([profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' })])),
      [CREATE_PROFILE]: () => ok(business),
      'GET /v1/me': () => ok({ ...me([profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' }), business]), receiptAi: START }),
    });
    await chooseTile(user, 'For a business');
    await passwordStep(user);
    await user.type(await screen.findByLabelText('Business name'), 'Rana Studio');
    await user.type(screen.getByLabelText('Address'), '12 Omar Street');
    await user.type(screen.getByLabelText('City'), 'Ramallah');
    await user.selectOptions(screen.getByLabelText('Country'), 'PS');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('heading', { name: 'Read receipts with AI?' })).toBeInTheDocument();
  });

  it('PT1: skipped when the ask is not start (an older API, or not available)', async () => {
    const { router } = await toScan3({ 'GET /v1/me': () => ok(meWith({ ...START, ask: null })) });
    await waitFor(() => expect(locationOf(router)).toMatch(/\/p\/[0-9a-f-]{36}\/expenses/));
    expect(screen.queryByRole('heading', { name: 'Read receipts with AI?' })).not.toBeInTheDocument();
  });
});
