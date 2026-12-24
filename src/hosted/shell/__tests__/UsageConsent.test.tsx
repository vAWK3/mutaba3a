import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_A, emptyProfileRoutes, fail, me, ok, renderPortal, stubApi, openYou, openYouEnd } from '../../__tests__/harness';
import { USAGE_PENDING_KEY, USAGE_RECORD_KEY, resetPortalUsageForTests } from '../../analytics/portalAnalytics';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-155 through the real shell: the usage ask, the You › App toggle, and sign-out keeping an accepted choice (its ID goes, MUT-778). Since
 * MUT-1115 (ADR-386) the ask is the consent engine's drawer, decided by `/v1/me` `consents` (the server keeps one answer
 * per person), and every answer is PUT to /v1/me/consents/usage_analytics. PostHog itself is a spy.
 */

const { build, sdk, consent } = vi.hoisted(() => {
  // Like the real SDK with opt_out_capturing_by_default: opted out until opted in
  const consent = { out: true };
  return {
    build: { key: 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' },
    consent,
    sdk: {
      init: vi.fn(),
      capture: vi.fn(),
      opt_out_capturing: vi.fn(() => {
        consent.out = true;
      }),
      opt_in_capturing: vi.fn(() => {
        consent.out = false;
      }),
      has_opted_out_capturing: vi.fn(() => consent.out),
      reset: vi.fn(),
    },
  };
});
vi.mock('../../../lib/analytics/posthogKey', () => ({
  get POSTHOG_KEY() {
    return build.key;
  },
}));
vi.mock('posthog-js', () => ({ default: sdk }));

const USER_ID = me().user.id;
const captured = () => sdk.capture.mock.calls.map(([event]) => event);
const region = () => screen.queryByRole('complementary', { name: 'Share usage counts?' });

type Answer = { version: number; choice: 'yes' | 'no' } | null;
/** The person's `usage_analytics` consent as `/v1/me` carries it: the catalog is at version 2, a v1 answer is a history. */
const consentOf = (answer: Answer, ask: boolean) => ({ id: 'usage_analytics', version: 2, answer: answer && { ...answer, answeredAt: '2026-12-01T09:00:00.000Z' }, ask });
const meWith = (consents?: ReturnType<typeof consentOf>[]): Me => ({ ...me(), ...(consents ? { consents } : {}) });
const ASK = [consentOf(null, true)];
const answers = () => api.calls.filter((c) => c.method === 'PUT' && c.url.pathname === '/v1/me/consents/usage_analytics').map((c) => c.body);
let api: ReturnType<typeof stubApi>;

function serve(consents?: ReturnType<typeof consentOf>[], putAs?: ReturnType<typeof consentOf>) {
  let signedOut = false;
  api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => (signedOut ? fail(401, 'UNAUTHENTICATED') : ok(meWith(consents))),
    'PUT /v1/me/consents/usage_analytics': (request) => {
      const body = request.body as { version: number; choice: 'yes' | 'no' };
      return ok(putAs ?? consentOf({ version: body.version, choice: body.choice }, false));
    },
    'DELETE /v1/sessions/current': () => {
      signedOut = true;
      return new Response(null, { status: 204 });
    },
  });
}

/** MUT-425: the switch lives on You › App (was the account menu); the You island opens the page (MUT-426). */
async function openApp(user: ReturnType<typeof renderPortal>['user']) {
  await openYou(user, 'privacy');
  await screen.findByRole('radiogroup', { name: 'Language' });
}

beforeEach(() => {
  resetPortalUsageForTests();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  Object.values(sdk).forEach((fn) => fn.mockClear());
  consent.out = true;
  build.key = 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  serve(ASK);
});

describe('The usage ask (MUT-155, MUT-1115)', () => {
  it('asks on Home with both lists and two equal buttons, and loads nothing before an answer', async () => {
    renderPortal(`/p/${ORG_A}`);
    const ask = await screen.findByRole('complementary', { name: 'Share usage counts?' });
    expect(within(within(ask).getByRole('list', { name: 'Included' })).getAllByRole('listitem')).toHaveLength(4);
    expect(within(within(ask).getByRole('list', { name: 'Never included' })).getAllByRole('listitem')).toHaveLength(4);
    const share = within(ask).getByRole('button', { name: 'Share' });
    const decline = within(ask).getByRole('button', { name: "Don't share" });
    expect(share.className).toBe(decline.className);
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.capture).not.toHaveBeenCalled();
  });

  it('moves focus to its title, and Escape does not close it', async () => {
    const { user } = renderPortal(`/p/${ORG_A}`);
    const ask = await screen.findByRole('complementary', { name: 'Share usage counts?' });
    await waitFor(() => expect(within(ask).getByRole('heading', { name: 'Share usage counts?' })).toHaveFocus());
    await user.keyboard('{Escape}');
    expect(region()).toBeInTheDocument();
    await user.tab();
    expect(within(ask).getByRole('button', { name: 'Share' })).toHaveFocus();
    await user.tab();
    expect(within(ask).getByRole('button', { name: "Don't share" })).toHaveFocus();
  });

  it('Share starts counting only after the click, keeps the answer with the account, and hides the ask', async () => {
    const { user } = renderPortal(`/p/${ORG_A}`);
    const ask = await screen.findByRole('complementary', { name: 'Share usage counts?' });
    expect(captured()).toEqual([]);
    await user.click(within(ask).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(sdk.capture).toHaveBeenCalledWith('analytics_opted_in', { prompt: 'first_run' }));
    expect(region()).toBeNull();
    await waitFor(() => expect(answers()).toEqual([{ version: 2, choice: 'yes', source: 'prompt', surface: 'portal' }]));
    expect(JSON.parse(localStorage.getItem(USAGE_RECORD_KEY)!)).toEqual({ owner: USER_ID, choice: 'on' });
  });

  it("Don't share sends nothing to PostHog and is not asked again on the next visit", async () => {
    const { user, unmount } = renderPortal(`/p/${ORG_A}`);
    await user.click(within(await screen.findByRole('complementary', { name: 'Share usage counts?' })).getByRole('button', { name: "Don't share" }));
    expect(region()).toBeNull();
    await waitFor(() => expect(answers()).toEqual([{ version: 2, choice: 'no', source: 'prompt', surface: 'portal' }]));
    expect(sdk.init).not.toHaveBeenCalled();
    unmount();
    resetPortalUsageForTests();
    serve([consentOf({ version: 2, choice: 'no' }, false)]);
    renderPortal(`/p/${ORG_A}`);
    await screen.findByRole('link', { name: /^Settings/ });
    expect(region()).toBeNull();
    expect(sdk.init).not.toHaveBeenCalled();
  });

  it('does not ask a person who answered on the phone, and counts them when it was a yes', async () => {
    serve([consentOf({ version: 2, choice: 'yes' }, false)]);
    renderPortal(`/p/${ORG_A}`);
    await waitFor(() => expect(captured()).toEqual(['portal_opened']));
    expect(region()).toBeNull();
    expect(answers()).toEqual([]);
  });

  it('asks a v1 decline once more, as v2', async () => {
    serve([consentOf({ version: 1, choice: 'no' }, true)]);
    const { user } = renderPortal(`/p/${ORG_A}`);
    await user.click(within(await screen.findByRole('complementary', { name: 'Share usage counts?' })).getByRole('button', { name: "Don't share" }));
    await waitFor(() => expect(answers()).toEqual([{ version: 2, choice: 'no', source: 'prompt', surface: 'portal' }]));
  });

  it('never asks a deep-linked page, only Home', async () => {
    renderPortal(`/p/${ORG_A}/payments`);
    await screen.findByRole('heading', { level: 1 });
    expect(region()).toBeNull();
  });

  it('does not ask when the server copy is missing', async () => {
    serve(undefined);
    renderPortal(`/p/${ORG_A}`);
    await screen.findByRole('link', { name: /^Settings/ });
    expect(region()).toBeNull();
    expect(sdk.init).not.toHaveBeenCalled();
  });

  it('uploads a v1 yes this browser kept as a legacy answer, once, and does not ask', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: USER_ID, choice: 'on' }));
    renderPortal(`/p/${ORG_A}`);
    await waitFor(() => expect(captured()).toEqual(['portal_opened']));
    expect(answers()).toEqual([{ version: 1, choice: 'yes', source: 'legacy', surface: 'portal' }]);
    expect(region()).toBeNull();
  });

  it("uploads a v1 off as legacy, and asks again when the server's rule says so", async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: USER_ID, choice: 'off' }));
    serve(ASK, consentOf({ version: 1, choice: 'no' }, true));
    renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('complementary', { name: 'Share usage counts?' })).toBeInTheDocument();
    expect(answers()).toEqual([{ version: 1, choice: 'no', source: 'legacy', surface: 'portal' }]);
  });

  it("silences another person's cached yes until this person answers", async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: 'someone-else', choice: 'on' }));
    renderPortal(`/p/${ORG_A}`);
    await screen.findByRole('complementary', { name: 'Share usage counts?' });
    expect(captured()).toEqual([]);
    expect(localStorage.getItem(USAGE_RECORD_KEY)).toBeNull();
  });

  it('keeps an answer the server could not take, and sends it at the next visit', async () => {
    api = stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => ok(meWith(ASK)),
      'PUT /v1/me/consents/usage_analytics': () => new Response(null, { status: 503 }),
    });
    const { user, unmount } = renderPortal(`/p/${ORG_A}`);
    await user.click(within(await screen.findByRole('complementary', { name: 'Share usage counts?' })).getByRole('button', { name: "Don't share" }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(USAGE_PENDING_KEY)!)).toMatchObject({ owner: USER_ID, choice: 'no', source: 'prompt' }));
    unmount();
    resetPortalUsageForTests();
    serve(ASK);
    renderPortal(`/p/${ORG_A}`);
    await waitFor(() => expect(answers()).toEqual([{ version: 2, choice: 'no', source: 'prompt', surface: 'portal' }]));
    expect(region()).toBeNull();
    expect(localStorage.getItem(USAGE_PENDING_KEY)).toBeNull();
  });

  it('shows nothing at all when the build has no key', async () => {
    build.key = '';
    const { user } = renderPortal(`/p/${ORG_A}`);
    await openApp(user);
    expect(region()).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Share usage counts' })).toBeNull();
  });

  it('reads in Arabic for an Arabic reader', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    renderPortal(`/p/${ORG_A}`);
    const ask = await screen.findByRole('complementary', { name: 'هل تشارك إحصاءات الاستخدام؟' });
    expect(within(ask).getByRole('button', { name: 'مشاركة' })).toBeInTheDocument();
    expect(within(ask).getByRole('button', { name: 'عدم المشاركة' })).toBeInTheDocument();
  });
});

describe('You › App toggle (MUT-155, MUT-425)', () => {
  it('reflects the choice and turns it off with one last note', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: USER_ID, choice: 'on' }));
    const { user } = renderPortal(`/p/${ORG_A}`);
    await waitFor(() => expect(captured()).toContain('portal_opened'));
    await openApp(user);
    const toggle = screen.getByRole('switch', { name: 'Share usage counts' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(captured().filter((event) => event !== 'settings_opened')).toEqual(['portal_opened', 'analytics_opted_out']);
    expect(sdk.opt_out_capturing).toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(USAGE_RECORD_KEY)!)).toEqual({ owner: USER_ID, choice: 'off' });
  });

  it('turns it on from You › App, saying so', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: USER_ID, choice: 'off' }));
    const { user } = renderPortal(`/p/${ORG_A}`);
    await openApp(user);
    const toggle = screen.getByRole('switch', { name: 'Share usage counts' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    await waitFor(() => expect(sdk.capture).toHaveBeenCalledWith('analytics_opted_in', { prompt: 'settings' }));
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(answers()).toContainEqual({ version: 2, choice: 'yes', source: 'settings', surface: 'portal' }));
  });
});

describe('Sign-out (MUT-155, README rule 6)', () => {
  it('keeps an accepted choice and drops its ID, sending nothing (MUT-778)', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: USER_ID, choice: 'on' }));
    localStorage.setItem('ph_phc_test_posthog', '{"distinct_id":"x"}');
    const { user } = renderPortal(`/p/${ORG_A}`);
    await waitFor(() => expect(captured()).toEqual(['portal_opened']));
    await openYouEnd(user);
    await user.click(screen.getByRole('button', { name: /^Sign out/ }));
    await screen.findByRole('button', { name: /^Sign in/ });
    expect(JSON.parse(localStorage.getItem(USAGE_RECORD_KEY)!)).toEqual({ owner: USER_ID, choice: 'on' });
    expect(localStorage.getItem('ph_phc_test_posthog')).toBeNull();
    expect(captured().filter((event) => event !== 'settings_opened')).toEqual(['portal_opened']);
    expect(sdk.reset).toHaveBeenCalledWith(true);
  });
});
