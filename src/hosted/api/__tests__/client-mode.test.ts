import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODE_KEY, setMode } from '../../session/mode';

/**
 * Where `request()` sends a call (MUT-286, brief §2.6): the server for a
 * `remote` hint, the local backend for `local`, and with no hint one probe of
 * `/v1/me` decides. Sign-in and setup always go to the server. The local
 * backend is faked here (its own tests drive the real one); `fetch` is a spy.
 */

const localFetch = vi.fn<(request: Request) => Promise<Response>>();
const boot = vi.fn();

vi.mock('@mut/local-backend', () => ({ bootLocalBackend: () => boot() }));

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ME = { user: { id: 'u' }, profiles: [] };

type Api = Awaited<ReturnType<typeof freshClient>>['api'];

async function freshClient() {
  vi.resetModules();
  return import('../client');
}

describe('request() by mode', () => {
  const fetchSpy = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

  beforeEach(() => {
    localStorage.clear();
    fetchSpy.mockReset();
    localFetch.mockReset();
    boot.mockReset();
    boot.mockResolvedValue({ fetch: localFetch, onRemoteWrite: () => () => {}, exportRecords: () => Promise.resolve(new Blob()), readRecordsFile: vi.fn() });
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('remote: the server answers, the local chunk is never loaded', async () => {
    const { api } = await freshClient();
    setMode('remote');
    fetchSpy.mockImplementation(() => Promise.resolve(json(200, ME)));

    await api.me();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(boot).not.toHaveBeenCalled();
  });

  it('local: the local backend answers the same call, as a Request for the page origin', async () => {
    const { api } = await freshClient();
    setMode('local');
    localFetch.mockImplementation(() => Promise.resolve(json(200, ME)));

    const me = await api.me();

    expect(me).toEqual(ME);
    expect(fetchSpy).not.toHaveBeenCalled();
    const sent = localFetch.mock.calls[0]?.[0];
    expect(new URL(sent!.url).pathname).toBe('/v1/me');
  });

  it('local: a customer opening a quote link goes to the server (MUT-2214)', async () => {
    const { api } = await freshClient();
    setMode('local');
    fetchSpy.mockResolvedValue(json(200, { state: 'open' }));

    await api.viewQuoteLink('qa-token');

    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/v1/quote-links/view');
    expect(localFetch).not.toHaveBeenCalled();
  });

  it('local: sign-in still goes to the server (brief §2.6)', async () => {
    const { api } = await freshClient();
    setMode('local');
    fetchSpy.mockResolvedValue(json(201, ME));

    await api.signIn({ email: 'a@b.ps', password: 'secret-password' });

    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/v1/sessions');
    expect(localFetch).not.toHaveBeenCalled();
  });

  it('local: a setup link is checked by the server', async () => {
    const { api } = await freshClient();
    setMode('local');
    fetchSpy.mockResolvedValue(json(200, { state: 'valid' }));

    await api.checkSetupLink('token');

    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/v1/account-setup/check');
  });

  // MUT-368: the self-service doors and both requests are the server's, whatever the mode; the in-page backend
  // has no mailer, so answering them locally would tell a person "check your email" for a mail that never leaves.
  it.each([
    ['local', 'doors', (api: Api) => api.selfService(), 'GET', '/v1/self-service'],
    ['local', 'signup', (api: Api) => api.signup({ email: 'a@b.ps', locale: 'ar', turnstileToken: 't' }), 'POST', '/v1/signups'],
    ['local', 'join code', (api: Api) => api.joinCode('abc123'), 'GET', '/v1/join/abc123'],
    // MUT-2052: a campaign mail's link: the server records the open and says where it leads.
    ['local', 'mail link', (api: Api) => api.openMailLink('a.1.b.c'), 'POST', '/v1/mail-links/a.1.b.c'],
    ['local', 'recovery', (api: Api) => api.recoverAccount({ email: 'a@b.ps', locale: 'ar', turnstileToken: 't' }), 'POST', '/v1/account-recovery'],
    ['probe', 'signup', (api: Api) => api.signup({ email: 'a@b.ps', locale: 'en', turnstileToken: 't' }), 'POST', '/v1/signups'],
    // MUT-596: Sign in with Malafat runs signed out; every step is the server's.
    ['local', 'Malafat office', (api: Api) => api.malafatOffice('sader'), 'GET', '/v1/auth/malafat/office?tenant=sader'],
    ['local', 'Malafat exchange', (api: Api) => api.malafatExchange('code'), 'POST', '/v1/auth/malafat/exchange'],
    ['local', 'Malafat link', (api: Api) => api.malafatLink({ ticket: 't', password: 'p' }), 'POST', '/v1/auth/malafat/link'],
    ['probe', 'Malafat consent', (api: Api) => api.malafatConsent({ ticket: 't' }), 'POST', '/v1/auth/malafat/consent'],
  ] as const)('%s: the %s request goes straight to the server, with no probe first', async (mode, _name, call, method, path) => {
    const { api } = await freshClient();
    if (mode === 'local') setMode('local');
    fetchSpy.mockResolvedValue(json(202, { status: 'sent' }));

    await call(api);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(path);
    expect(fetchSpy.mock.calls[0]?.[1]?.method).toBe(method);
    expect(boot).not.toHaveBeenCalled();
  });

  // `freshClient()` loads a new mode module too, which starts at production's default (`probe`), not the test
  // setup's pinned `remote`: with localStorage cleared, these calls really have no hint.
  describe('no hint', () => {

    // MUT-513 (ADR-230): a 401 means nobody is signed in, but this browser hasn't chosen yet. Nothing is saved, the
    // local chunk isn't loaded (no IndexedDB before a choice), and every later call is answered 401 without a request.
    it('a 401 from the probe leaves the browser undecided: nothing saved, nothing local, no second request', async () => {
      const { api, ApiError } = await freshClient();
      const { currentMode } = await import('../../session/mode');
      fetchSpy.mockResolvedValue(json(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }));

      await expect(api.me()).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
      await expect(api.customers('p')).rejects.toBeInstanceOf(ApiError);

      expect(currentMode()).toBe('undecided');
      expect(localStorage.getItem(MODE_KEY)).toBeNull();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(boot).not.toHaveBeenCalled();
    });

    it('every call waiting on the same probe gets the 401 too, never the local backend', async () => {
      const { api } = await freshClient();
      fetchSpy.mockResolvedValue(json(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }));

      const results = await Promise.allSettled([api.me(), api.customers('p')]);

      expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(boot).not.toHaveBeenCalled();
    });

    it('undecided: a 401 is not an ended session, so the session layer is never told', async () => {
      const { api, setUnauthorisedHandler } = await freshClient();
      const onUnauthorised = vi.fn();
      setUnauthorisedHandler(onUnauthorised);
      fetchSpy.mockResolvedValue(json(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }));

      await expect(api.me()).rejects.toMatchObject({ status: 401 });
      await expect(api.me()).rejects.toMatchObject({ status: 401 });

      expect(onUnauthorised).not.toHaveBeenCalled();
    });

    it('undecided: sign-in, signup and the doors still go to the server', async () => {
      const { api } = await freshClient();
      fetchSpy.mockResolvedValueOnce(json(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }));
      await expect(api.me()).rejects.toMatchObject({ status: 401 });
      fetchSpy.mockResolvedValue(json(201, ME));

      await api.signIn({ email: 'a@b.ps', password: 'secret-password' });

      expect(fetchSpy).toHaveBeenLastCalledWith('/v1/sessions', expect.anything());
    });

    // Review (red team): a Retry still in flight must not overwrite a choice made meanwhile (Try, this visit only)
    it.each([
      [401, 'local'],
      [200, 'local'],
    ] as const)('a %s that lands after the person chose this device leaves the choice alone', async (status, chosen) => {
      const { api } = await freshClient();
      const mode = await import('../../session/mode');
      let answer: (response: Response) => void = () => {};
      fetchSpy.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
      const pending = api.me().catch(() => undefined);

      mode.setUnhintedMode(chosen);
      answer(status === 200 ? json(200, ME) : json(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }));
      await pending;

      expect(mode.currentMode()).toBe(chosen);
      expect(localStorage.getItem(MODE_KEY)).toBeNull();
    });

    it('undecided, then Try: the chosen mode wins and the local backend answers', async () => {
      const { api } = await freshClient();
      fetchSpy.mockResolvedValue(json(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }));
      localFetch.mockImplementation(() => Promise.resolve(json(200, ME)));
      await expect(api.me()).rejects.toMatchObject({ status: 401 });

      const mode = await import('../../session/mode');
      mode.setMode('local');

      await expect(api.me()).resolves.toEqual(ME);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('a 200 from the probe means a live session from before local mode: remote, and remembered', async () => {
      const { api } = await freshClient();
      fetchSpy.mockImplementation(() => Promise.resolve(json(200, ME)));

      await api.me();

      expect(localStorage.getItem(MODE_KEY)).toBe('remote');
      expect(boot).not.toHaveBeenCalled();
    });

    it('an outage decides nothing: the server is asked, nothing is saved, and the next call probes again', async () => {
      const { api, ApiError } = await freshClient();
      fetchSpy.mockResolvedValue(json(503, { error: { code: 'UNAVAILABLE', message: 'down' } }));

      await expect(api.me()).rejects.toBeInstanceOf(ApiError);
      await expect(api.me()).rejects.toBeInstanceOf(ApiError);

      expect(localStorage.getItem(MODE_KEY)).toBeNull();
      expect(fetchSpy).toHaveBeenCalledTimes(4); // probe + request, twice
      expect(boot).not.toHaveBeenCalled();
    });

    it('offline decides nothing either: a network error, no hint saved', async () => {
      const { api } = await freshClient();
      fetchSpy.mockRejectedValue(new TypeError('offline'));

      await expect(api.me()).rejects.toMatchObject({ code: 'NETWORK' });
      expect(localStorage.getItem(MODE_KEY)).toBeNull();
    });
  });

  it('a local 401 never ends a session: only the server\'s does', async () => {
    const { api, setUnauthorisedHandler } = await freshClient();
    setMode('local');
    const onUnauthorised = vi.fn();
    setUnauthorisedHandler(onUnauthorised);
    localFetch.mockResolvedValue(json(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }));

    await expect(api.customers('p')).rejects.toMatchObject({ status: 401 });

    expect(onUnauthorised).not.toHaveBeenCalled();
  });

  it.each([
    ['LocalFormatTooNewError', 'LOCAL_FORMAT_TOO_NEW'],
    ['LocalSaveFailedError', 'LOCAL_SAVE_FAILED'],
  ])('%s stops the page: its own error, and the stop handler hears it (D1, review)', async (name, code) => {
    const { api, setLocalStopHandler } = await freshClient();
    setMode('local');
    const onStop = vi.fn();
    setLocalStopHandler(onStop);
    const stop = new Error('stop');
    stop.name = name;
    localFetch.mockRejectedValue(stop);

    await expect(api.customers('p')).rejects.toMatchObject({ code });
    expect(onStop).toHaveBeenCalledWith(code);
  });

  it('a server that can\'t be reached is still NETWORK, and never stops the page', async () => {
    const { api, setLocalStopHandler } = await freshClient();
    setMode('remote');
    const onStop = vi.fn();
    setLocalStopHandler(onStop);
    fetchSpy.mockRejectedValue(new TypeError('offline'));

    await expect(api.me()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(onStop).not.toHaveBeenCalled();
  });

  it('a local backend that can\'t run is its own error, not "offline", and is retried on the next call (review)', async () => {
    const { api } = await freshClient();
    setMode('local');
    boot.mockRejectedValueOnce(new Error('IndexedDB blocked'));
    localFetch.mockImplementation(() => Promise.resolve(json(200, ME)));

    await expect(api.me()).rejects.toMatchObject({ code: 'LOCAL_UNAVAILABLE' });
    await expect(api.me()).resolves.toEqual(ME);
    expect(boot).toHaveBeenCalledTimes(2);
  });
});
