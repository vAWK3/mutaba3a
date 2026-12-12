import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  USAGE_RECORD_KEY,
  choosePortalUsage,
  endPortalUsage,
  resetPortalUsageForTests,
  syncPortalUsage,
  trackGuide,
  trackPrompt,
  trackOfferShown,
  trackPortal,
  usePortalUsage,
} from '../portalAnalytics';

const { build, sdk, calls } = vi.hoisted(() => {
  const calls: string[] = [];
  const sdk = {
    init: vi.fn((key: string) => calls.push(`init:${key}`)),
    capture: vi.fn((event: string) => calls.push(`capture:${event}`)),
    opt_out_capturing: vi.fn(() => calls.push('opt_out')),
    opt_in_capturing: vi.fn(() => calls.push('opt_in')),
    reset: vi.fn(() => calls.push('reset')),
    // Like the real SDK with opt_out_capturing_by_default: opted out until opted in
    opted: { out: true },
    has_opted_out_capturing: vi.fn((): boolean => sdk.opted.out),
  };
  sdk.opt_in_capturing.mockImplementation(() => {
    calls.push('opt_in');
    sdk.opted.out = false;
  });
  sdk.opt_out_capturing.mockImplementation(() => {
    calls.push('opt_out');
    sdk.opted.out = true;
  });
  return { build: { key: 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' }, sdk, calls };
});
vi.mock('../../../lib/analytics/posthogKey', () => ({
  get POSTHOG_KEY() {
    return build.key;
  },
}));
vi.mock('posthog-js', () => ({ default: sdk }));

const ME = 'user-1';
const OTHER = 'user-2';
const record = () => JSON.parse(localStorage.getItem(USAGE_RECORD_KEY) ?? 'null');

beforeEach(() => {
  resetPortalUsageForTests();
  localStorage.clear();
  calls.length = 0;
  for (const fn of [sdk.init, sdk.capture, sdk.opt_out_capturing, sdk.opt_in_capturing, sdk.reset, sdk.has_opted_out_capturing]) fn.mockClear();
  sdk.opted.out = true;
  sessionStorage.clear();
  build.key = 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  document.documentElement.lang = 'en';
});

describe('before anyone chooses', () => {
  it('asks, and loads nothing', async () => {
    await syncPortalUsage(ME);
    expect(usePortalUsage.getState()).toMatchObject({ choice: null, owner: ME });
    expect(calls).toEqual([]);
  });

  it('sends nothing for a save while no choice is made', async () => {
    await syncPortalUsage(ME);
    await trackPortal('income_recorded', { currency: 'USD', paid: true });
    expect(calls).toEqual([]);
  });

  it('does nothing at all in a build without a key, and never asks', async () => {
    build.key = '';
    await syncPortalUsage(ME);
    expect(usePortalUsage.getState().choice).toBe('unavailable');
    await choosePortalUsage('on', 'first_run');
    expect(calls).toEqual([]);
  });
});

describe('turning it on', () => {
  it('starts the SDK only now, with the portal config, then sends analytics_opted_in', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    expect(calls).toEqual([`init:${build.key}`, 'opt_in', 'capture:analytics_opted_in']);
    expect(sdk.opt_in_capturing).toHaveBeenCalledWith({ captureEventName: false });
    const [, options] = sdk.init.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(options).toMatchObject({ persistence: 'localStorage', request_batching: false, person_profiles: 'never', autocapture: false, opt_out_capturing_by_default: true });
    expect(sdk.capture).toHaveBeenCalledWith('analytics_opted_in', { prompt: 'first_run' });
    expect(record()).toEqual({ owner: ME, choice: 'on' });
  });

  it('counts the portal opening once per page load when already on', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: ME, choice: 'on' }));
    await syncPortalUsage(ME);
    await syncPortalUsage(ME);
    expect(calls).toEqual([`init:${build.key}`, 'opt_in', 'capture:portal_opened']);
  });

  it('sends saves while on', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'settings');
    await trackPortal('expense_recorded', { currency: 'ILS' });
    expect(sdk.capture).toHaveBeenLastCalledWith('expense_recorded', { currency: 'ILS' });
  });

  it('counts the launch offer once per page view per place (MUT-525 D10)', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'settings');
    trackOfferShown('launch_2026', 'banner');
    trackOfferShown('launch_2026', 'banner');
    trackOfferShown('launch_2026', 'drawer');
    await vi.waitFor(() => expect(calls.filter((c) => c === 'capture:billing_offer_shown')).toHaveLength(2));
    expect(sdk.capture).toHaveBeenCalledWith('billing_offer_shown', { offer: 'launch_2026', place: 'banner' });
    expect(sdk.capture).toHaveBeenCalledWith('billing_offer_shown', { offer: 'launch_2026', place: 'drawer' });
  });
});

describe('guide events (MUT-674)', () => {
  it('counts a guide opened and finished, with only its id, for a person who opted in', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'settings');
    trackGuide('guide_opened', 'tax-authority');
    trackGuide('guide_finished', 'tax-authority');
    await vi.waitFor(() => expect(sdk.capture).toHaveBeenCalledWith('guide_finished', { guide: 'tax_authority' }));
    expect(sdk.capture).toHaveBeenCalledWith('guide_opened', { guide: 'tax_authority' });
  });

  it('sends nothing before a choice, or after Not now', async () => {
    await syncPortalUsage(ME);
    trackGuide('guide_opened', 'tax-authority');
    await choosePortalUsage('off', 'settings');
    calls.length = 0;
    trackGuide('guide_opened', 'tax-authority');
    await Promise.resolve();
    expect(calls).toEqual([]);
  });
});

describe('feature prompt events (MUT-611)', () => {
  it('counts a prompt shown and answered, with the contract’s ids and no more', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'settings');
    trackPrompt('prompt_shown', 'bankTexts');
    trackPrompt('prompt_answered', 'scan', 'show_me');
    await vi.waitFor(() => expect(sdk.capture).toHaveBeenCalledWith('prompt_answered', { tip: 'scan', answer: 'show_me' }));
    expect(sdk.capture).toHaveBeenCalledWith('prompt_shown', { tip: 'bank_texts' });
  });

  it('sends nothing before a choice', async () => {
    await syncPortalUsage(ME);
    trackPrompt('prompt_shown', 'scan');
    await Promise.resolve();
    expect(calls).toEqual([]);
  });
});

describe('turning it off', () => {
  it('sends one last note, opts out, resets, and deletes the ID from both storages', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    localStorage.setItem('ph_phc_x_posthog', '{"distinct_id":"abc"}');
    localStorage.setItem('__ph_opt_in_out_phc_x', '1');
    sessionStorage.setItem('ph_phc_x_window_id', 'w');
    calls.length = 0;
    await choosePortalUsage('off', 'settings');
    expect(calls).toEqual(['capture:analytics_opted_out', 'opt_out', 'reset']);
    expect(sdk.reset).toHaveBeenCalledWith(true);
    expect(Object.keys(localStorage).filter((k) => /ph_/.test(k))).toEqual([]);
    expect(Object.keys(sessionStorage).filter((k) => /ph_/.test(k))).toEqual([]);
    expect(record()).toEqual({ owner: ME, choice: 'off' });
  });

  it('sends nothing afterwards', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    await choosePortalUsage('off', 'settings');
    calls.length = 0;
    await trackPortal('payment_recorded', { currency: 'EUR' });
    expect(calls).toEqual([]);
  });

  it('declining at the prompt sends nothing and never loads the SDK', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('off', 'first_run');
    expect(calls).toEqual([]);
    // MUT-1115: a decline is an answer, kept (and sent to the server) like any other
    expect(record()).toEqual({ owner: ME, choice: 'off' });
    expect(usePortalUsage.getState().choice).toBe('off');
  });

  it('turning it on again in the same page starts a fresh ID with no $opt_in event', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    await choosePortalUsage('off', 'settings');
    calls.length = 0;
    await choosePortalUsage('on', 'settings');
    expect(calls).toEqual(['reset', 'opt_in', 'capture:analytics_opted_in']);
    expect(sdk.opt_in_capturing).toHaveBeenCalledWith({ captureEventName: false });
  });
});

describe('answers given while the SDK is still loading win (review F2, F3)', () => {
  it('turning it off before the SDK arrives sends nothing at all', async () => {
    await syncPortalUsage(ME);
    const turningOn = choosePortalUsage('on', 'first_run');
    await choosePortalUsage('off', 'first_run');
    await turningOn;
    expect(sdk.capture).not.toHaveBeenCalled();
    expect(sdk.opt_in_capturing).not.toHaveBeenCalled();
  });

  it('signing out while the opening is being counted sends nothing', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: ME, choice: 'on' }));
    const opening = syncPortalUsage(ME);
    endPortalUsage();
    await opening;
    expect(sdk.capture).not.toHaveBeenCalled();
  });

  it('a save made right after a reload waits for the SDK instead of being lost', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: ME, choice: 'on' }));
    const opening = syncPortalUsage(ME);
    const save = trackPortal('income_recorded', { currency: 'USD', paid: true });
    await Promise.all([opening, save]);
    expect(calls).toEqual([`init:${build.key}`, 'opt_in', 'capture:portal_opened', 'capture:income_recorded']);
  });
});

describe('another tab (review F1)', () => {
  it('turning it off in another tab silences this one, with no last note from here', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    calls.length = 0;
    sessionStorage.setItem('ph_phc_x_window_id', 'w');
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: ME, choice: 'off' }));
    window.dispatchEvent(new StorageEvent('storage', { key: USAGE_RECORD_KEY }));
    expect(usePortalUsage.getState().choice).toBe('off');
    expect(calls).toEqual(['opt_out', 'reset']);
    // This tab's own sessionStorage, which the other tab can't reach
    expect(Object.keys(sessionStorage).filter((k) => /ph_/.test(k))).toEqual([]);
    await trackPortal('expense_recorded', { currency: 'ILS' });
    expect(sdk.capture).not.toHaveBeenCalledWith('expense_recorded', expect.anything());
  });

  it('a save in a tab that missed the change is still dropped (the record is read again)', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    calls.length = 0;
    localStorage.removeItem(USAGE_RECORD_KEY);
    await trackPortal('payment_recorded', { currency: 'EUR' });
    expect(calls).toEqual(['opt_out', 'reset']);
    expect(usePortalUsage.getState().choice).toBeNull();
  });
});

describe('sign-out and another account (rule 6)', () => {
  // MUT-778 (Basel, 2026-12-12): the ID goes at sign-out, as the privacy policy says; the yes stays with the account.
  it('sign-out sends nothing, drops the ID and keeps an accepted choice for the next sign-in', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    localStorage.setItem('ph_phc_x_posthog', '{}');
    sessionStorage.setItem('ph_phc_x_window_id', 'w');
    calls.length = 0;
    endPortalUsage();
    expect(calls).toEqual(['opt_out', 'reset']);
    expect(sdk.capture).not.toHaveBeenCalledWith('analytics_opted_out');
    expect(record()).toEqual({ owner: ME, choice: 'on' });
    expect(Object.keys(localStorage).filter((k) => /ph_/.test(k))).toEqual([]);
    expect(Object.keys(sessionStorage).filter((k) => /ph_/.test(k))).toEqual([]);
    expect(usePortalUsage.getState().choice).toBeNull();
  });

  it('MUT-778: the same person signing in again counts under a fresh ID, without being asked', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    endPortalUsage();
    calls.length = 0;
    await syncPortalUsage(ME);
    expect(usePortalUsage.getState()).toMatchObject({ choice: 'on', owner: ME, ask: false });
    expect(calls).toEqual(['reset', 'opt_in', 'capture:portal_opened']);
  });

  it('sign-out forgets a deliberate "off" and the ID', async () => {
    await syncPortalUsage(ME);
    await choosePortalUsage('on', 'first_run');
    await choosePortalUsage('off', 'settings');
    localStorage.setItem('ph_phc_x_posthog', '{}');
    calls.length = 0;
    endPortalUsage();
    expect(calls).toEqual(['opt_out', 'reset']);
    expect(record()).toBeNull();
    expect(Object.keys(localStorage).filter((k) => /ph_/.test(k))).toEqual([]);
  });

  // MUT-778: only without the server's copy (offline, an old server) does the browser's yes carry over to another
  // account; with it, the person's own answer decides and someone with none is asked (UsageConsent.test.tsx, ADR-386).
  it('with no server answer to read, another account on this browser keeps the browser\'s yes', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: ME, choice: 'on' }));
    await syncPortalUsage(OTHER);
    expect(usePortalUsage.getState()).toMatchObject({ choice: 'on', owner: OTHER });
    expect(record()).toEqual({ owner: ME, choice: 'on' });
    expect(sdk.capture).toHaveBeenCalledWith('portal_opened');
  });

  it('another account is asked afresh after a previous "off", and the old ID is gone', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner: ME, choice: 'off' }));
    localStorage.setItem('ph_phc_x_posthog', '{"distinct_id":"old"}');
    await syncPortalUsage(OTHER);
    expect(usePortalUsage.getState()).toMatchObject({ choice: null, owner: OTHER });
    expect(localStorage.getItem(USAGE_RECORD_KEY)).toBeNull();
    expect(Object.keys(localStorage).filter((k) => /ph_/.test(k))).toEqual([]);
    expect(sdk.capture).not.toHaveBeenCalled();
  });

  it('an unreadable record counts as no choice', async () => {
    localStorage.setItem(USAGE_RECORD_KEY, '{oops');
    await syncPortalUsage(ME);
    expect(usePortalUsage.getState().choice).toBeNull();
  });
});

describe('failure never reaches the page', () => {
  it('swallows an SDK that fails to load, and stays silent', async () => {
    sdk.init.mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    await syncPortalUsage(ME);
    await expect(choosePortalUsage('on', 'first_run')).resolves.toBeUndefined();
    await expect(trackPortal('income_recorded', { currency: 'USD', paid: false })).resolves.toBeUndefined();
  });
});
