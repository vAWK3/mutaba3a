import { describe, it, expect, vi, beforeEach } from 'vitest';
import { countPublicPage, resetPortalUsageForTests, trackPartnerLinkOpened, trackPartnerSignupAttributed } from '../portalAnalytics';

/**
 * The public pages' counts (MUT-562, ADR-250): sent before anyone signs in, so never through the consented instance.
 * posthog-js is faked: `init` with a name returns that named instance, as the SDK does.
 */

const { build, sdk, publicPages } = vi.hoisted(() => {
  const publicPages = { capture: vi.fn() };
  const sdk = {
    init: vi.fn((_key: string, _options: Record<string, unknown>, name?: string) => (name === 'public' ? publicPages : undefined)),
    capture: vi.fn(),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    has_opted_out_capturing: vi.fn(() => true),
    reset: vi.fn(),
  };
  return { build: { key: 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' }, sdk, publicPages };
});
vi.mock('../../../lib/analytics/posthogKey', () => ({
  get POSTHOG_KEY() {
    return build.key;
  },
}));
vi.mock('posthog-js', () => ({ default: sdk }));

const METHOD = { event: 'sign_in_method_chosen', properties: { method: 'code', again: false } } as const;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  resetPortalUsageForTests();
  localStorage.clear();
  for (const fn of [sdk.init, sdk.capture, sdk.opt_in_capturing, sdk.opt_out_capturing, publicPages.capture]) fn.mockClear();
  build.key = 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
});

describe('countPublicPage', () => {
  it('sends the event once, through its own cookieless instance', async () => {
    countPublicPage(METHOD);
    await vi.waitFor(() => expect(publicPages.capture).toHaveBeenCalledWith(METHOD.event, METHOD.properties));

    expect(sdk.init).toHaveBeenCalledTimes(1);
    const [key, options, name] = sdk.init.mock.calls[0]!;
    expect(key).toBe(build.key);
    expect(name).toBe('public');
    expect(options).toMatchObject({ cookieless_mode: 'always', capture_pageview: false });
  });

  it('never touches the consented instance: no opt-in, nothing captured on it', async () => {
    countPublicPage(METHOD);
    await vi.waitFor(() => expect(publicPages.capture).toHaveBeenCalled());

    expect(sdk.capture).not.toHaveBeenCalled();
    expect(sdk.opt_in_capturing).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });

  it('a second event on the same page reuses the instance', async () => {
    countPublicPage(METHOD);
    countPublicPage(METHOD);
    await vi.waitFor(() => expect(publicPages.capture).toHaveBeenCalledTimes(2));

    expect(sdk.init).toHaveBeenCalledTimes(1);
  });

  it('a build with no key loads and sends nothing', async () => {
    build.key = '';
    countPublicPage(METHOD);
    await flush();

    expect(sdk.init).not.toHaveBeenCalled();
    expect(publicPages.capture).not.toHaveBeenCalled();
  });

  it('never throws to the page, even when the SDK does', async () => {
    publicPages.capture.mockImplementationOnce(() => {
      throw new Error('blocked');
    });

    expect(() => countPublicPage(METHOD)).not.toThrow();
    await flush();
  });
});

// MUT-582: the partner funnel's two signed-out events take the same cookieless instance.
describe('partner funnel, signed out', () => {
  it('partner_link_opened goes through the cookieless instance and writes nothing to the device', async () => {
    sessionStorage.clear();
    trackPartnerLinkOpened();
    await vi.waitFor(() => expect(publicPages.capture).toHaveBeenCalledWith('partner_link_opened', {}));

    expect(sdk.capture).not.toHaveBeenCalled();
    expect(sdk.opt_in_capturing).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });

  it('partner_signup_attributed carries only referred, on the same instance', async () => {
    trackPartnerSignupAttributed(false);
    await vi.waitFor(() => expect(publicPages.capture).toHaveBeenCalledWith('partner_signup_attributed', { referred: false }));
    expect(sdk.capture).not.toHaveBeenCalled();
  });

  it('a build with no key sends neither (debug, dev and QA builds carry no key, ADR-236)', async () => {
    build.key = '';
    trackPartnerLinkOpened();
    trackPartnerSignupAttributed(true);
    await flush();

    expect(sdk.init).not.toHaveBeenCalled();
    expect(publicPages.capture).not.toHaveBeenCalled();
  });
});
