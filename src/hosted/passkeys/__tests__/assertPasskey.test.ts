import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** MUT-1066: the modal ceremony cancels autofill first, and never outlives its timeout (iPadOS Safari left it unsettled). */
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn(), cancel: vi.fn(), autofill: vi.fn(async () => true) }));
vi.mock('@simplewebauthn/browser', async (importOriginal) => {
  const real = await importOriginal<typeof import('@simplewebauthn/browser')>();
  return {
    ...real,
    startAuthentication: browser.startAuthentication,
    browserSupportsWebAuthnAutofill: browser.autofill,
    WebAuthnAbortService: { ...real.WebAuthnAbortService, cancelCeremony: browser.cancel },
  };
});
import { assertPasskey, CEREMONY_TIMEOUT_GRACE_MS, passkeyAutofillSupport } from '../webauthn';

const OPTIONS = { challenge: 'abc', rpId: 'localhost', timeout: 120_000 };
const abort = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

beforeEach(() => {
  vi.useFakeTimers();
  browser.startAuthentication.mockReset();
  browser.cancel.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('assertPasskey (modal)', () => {
  it('a ceremony that never settles ends as a failure after the options timeout plus the grace, and is cancelled', async () => {
    browser.startAuthentication.mockImplementation(() => new Promise(() => {}));
    const outcome = assertPasskey(OPTIONS);
    let settled = false;
    void outcome.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(OPTIONS.timeout + CEREMONY_TIMEOUT_GRACE_MS - 1);
    expect(settled).toBe(false);
    browser.cancel.mockClear();
    await vi.advanceTimersByTimeAsync(1);
    await expect(outcome).resolves.toEqual({ kind: 'failed', error: 'Timeout' });
    expect(browser.cancel).toHaveBeenCalled();
  });

  it('cancels the outstanding autofill ceremony and waits for it to settle before the modal call', async () => {
    const order: string[] = [];
    let endAutofill: () => void = () => {};
    browser.startAuthentication.mockImplementation(({ useBrowserAutofill }: { useBrowserAutofill?: boolean }) => {
      if (useBrowserAutofill) return new Promise((_, reject) => (endAutofill = () => (order.push('autofill settled'), reject(abort()))));
      order.push('modal call');
      return Promise.resolve({ id: 'cred' });
    });
    browser.cancel.mockImplementation(() => order.push('cancel'));
    const autofill = assertPasskey(OPTIONS, true);
    const modal = assertPasskey(OPTIONS);
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(['cancel']);
    endAutofill();
    await expect(autofill).resolves.toEqual({ kind: 'cancelled' });
    await expect(modal).resolves.toEqual({ kind: 'ok', response: { id: 'cred' } });
    expect(order).toEqual(['cancel', 'autofill settled', 'modal call']);
  });

  it('does not wait forever for an autofill ceremony that ignores the cancel', async () => {
    browser.startAuthentication.mockImplementation(({ useBrowserAutofill }: { useBrowserAutofill?: boolean }) =>
      useBrowserAutofill ? new Promise(() => {}) : Promise.resolve({ id: 'cred' }),
    );
    void assertPasskey(OPTIONS, true);
    const modal = assertPasskey(OPTIONS);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(modal).resolves.toEqual({ kind: 'ok', response: { id: 'cred' } });
  });
});

describe('passkeyAutofillSupport', () => {
  it('is off on iPadOS Safari (Macintosh UA with touch points), on elsewhere', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', maxTouchPoints: 5 });
    await expect(passkeyAutofillSupport()).resolves.toBe(false);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', maxTouchPoints: 0 });
    await expect(passkeyAutofillSupport()).resolves.toBe(true);
  });
});
