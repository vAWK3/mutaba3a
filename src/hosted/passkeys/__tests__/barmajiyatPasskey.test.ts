import { afterEach, describe, expect, it, vi } from 'vitest';
import { BarmajiyatPasskeyError, exchangeCustomToken, inPlaceUsable, isRefusal, relatedOriginsSupport, signInWithBarmajiyatPasskey } from '../barmajiyatPasskey';
import { CANCELS_BEFORE_EMPHASIS, CancelCounter } from '../passkeyFlow';

vi.mock('@simplewebauthn/browser', async (importOriginal) => ({ ...(await importOriginal<typeof import('@simplewebauthn/browser')>()), browserSupportsWebAuthn: () => true }));

/** BAR-58 / BAR-59: capability detection, the in-place ceremony's outcomes, the token exchange, the cancel rule. No real WebAuthn. */

afterEach(() => vi.unstubAllGlobals());

describe('relatedOriginsSupport', () => {
  it.each([
    [{ getClientCapabilities: async () => ({ relatedOrigins: true }) }, 'yes'],
    [{ getClientCapabilities: async () => ({ relatedOrigins: false }) }, 'no'],
    [{ getClientCapabilities: async () => ({}) }, 'unknown'],
    [{ getClientCapabilities: async () => { throw new Error('x'); } }, 'unknown'],
    [{}, 'unknown'],
    [undefined, 'unknown'],
  ])('answers from %j', async (pkc, want) => {
    expect(await relatedOriginsSupport(pkc as never)).toBe(want);
  });
});

describe('inPlaceUsable', () => {
  it('needs the service URL and the API key in the build', async () => {
    expect(await inPlaceUsable(async () => 'yes')).toBe(false);
    vi.stubGlobal('__PASSKEY_SERVICE_URL__', 'https://passkey.example.test');
    expect(await inPlaceUsable(async () => 'yes')).toBe(false);
    vi.stubGlobal('__IDENTITY_API_KEY__', 'key');
    expect(await inPlaceUsable(async () => 'yes')).toBe(true);
  });
  it('is off where the browser says it does not honour related origins, on where it does not know', async () => {
    vi.stubGlobal('__PASSKEY_SERVICE_URL__', 'https://passkey.example.test');
    vi.stubGlobal('__IDENTITY_API_KEY__', 'key');
    expect(await inPlaceUsable(async () => 'no')).toBe(false);
    expect(await inPlaceUsable(async () => 'unknown')).toBe(true);
  });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const OPTIONS = { challengeId: 'c1', options: { challenge: 'abc', rpId: 'brmajiyat.com' } };

describe('exchangeCustomToken', () => {
  it('posts to the Identity Toolkit with the public key and returns the ID token', async () => {
    const fetcher = vi.fn(async () => json({ idToken: 'id-token' }));
    expect(await exchangeCustomToken('custom', 'k&y', fetcher)).toBe('id-token');
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=k%26y');
    expect(JSON.parse(init.body as string)).toEqual({ token: 'custom', returnSecureToken: true });
    expect(init.credentials).toBe('omit');
  });
  it('fails without an ID token', async () => {
    await expect(exchangeCustomToken('c', 'k', vi.fn(async () => json({})))).rejects.toBeInstanceOf(BarmajiyatPasskeyError);
  });
});

describe('signInWithBarmajiyatPasskey', () => {
  const setup = () => {
    vi.stubGlobal('__PASSKEY_SERVICE_URL__', 'https://passkey.example.test/');
    vi.stubGlobal('__IDENTITY_API_KEY__', 'key');
  };
  const assertion = { id: 'a', rawId: 'a', type: 'public-key', response: {}, clientExtensionResults: {} } as never;

  it('runs options, the sheet, verify and the exchange, in that order', async () => {
    setup();
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/sign-in/options')) return json(OPTIONS);
      if (u.endsWith('/sign-in/verify')) return json({ customToken: 'custom' });
      return json({ idToken: 'id-token' });
    });
    const assert = vi.fn(async () => ({ kind: 'ok' as const, response: assertion }));
    expect(await signInWithBarmajiyatPasskey({ fetcher: fetcher as never, assert })).toEqual({ kind: 'ok', idToken: 'id-token' });
    expect(fetcher.mock.calls.map((c) => String(c[0]).replace('https://passkey.example.test', ''))).toEqual(['/v1/passkeys/sign-in/options', '/v1/passkeys/sign-in/verify', 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=key']);
    expect(JSON.parse(fetcher.mock.calls[1]![1]!.body as string)).toEqual({ challengeId: 'c1', response: assertion });
  });
  it('a cancelled sheet is a cancel and goes no further', async () => {
    setup();
    const fetcher = vi.fn(async () => json(OPTIONS));
    expect(await signInWithBarmajiyatPasskey({ fetcher: fetcher as never, assert: async () => ({ kind: 'cancelled' }) })).toEqual({ kind: 'cancelled' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('a SecurityError means the browser does not honour the origin: use the page', async () => {
    setup();
    const out = await signInWithBarmajiyatPasskey({ fetcher: (async () => json(OPTIONS)) as never, assert: async () => ({ kind: 'failed', error: 'SecurityError' }) });
    expect(out).toEqual({ kind: 'unsupported' });
  });
  it('maps a service refusal to its code and a network failure to NETWORK', async () => {
    setup();
    const refused = (async (url: string | URL | Request) => (String(url).endsWith('/options') ? json(OPTIONS) : json({ error: { code: 'PASSKEY_REFUSED' } }, 401))) as never;
    expect(await signInWithBarmajiyatPasskey({ fetcher: refused, assert: async () => ({ kind: 'ok', response: assertion }) })).toEqual({ kind: 'failed', code: 'PASSKEY_REFUSED' });
    const down = (async () => { throw new TypeError('offline'); }) as never;
    expect(await signInWithBarmajiyatPasskey({ fetcher: down })).toEqual({ kind: 'failed', code: 'NETWORK' });
  });
  it('names which codes are a refusal of the passkey itself', () => {
    expect(['PASSKEY_REFUSED', 'CHALLENGE_INVALID', 'Timeout'].every(isRefusal)).toBe(true);
    expect(isRefusal('NETWORK')).toBe(false);
  });
});

describe('CancelCounter', () => {
  it('asks for email after two cancels in a row, and a success starts over', () => {
    const c = new CancelCounter();
    expect(CANCELS_BEFORE_EMPHASIS).toBe(2);
    expect(c.cancel()).toBe(false);
    expect(c.cancel()).toBe(true);
    c.reset();
    expect(c.emphasise).toBe(false);
    expect(c.cancel()).toBe(false);
  });
});
