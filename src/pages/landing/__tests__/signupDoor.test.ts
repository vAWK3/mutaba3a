import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  SIGNUP_DOOR_TIMEOUT_MS,
  doorsOnce,
  fetchDoors,
  resetSignupDoorForTests,
  signupHref,
  useLandingDoors,
  withVisitAcquisition,
} from '../signupDoor';

const PORTAL = 'https://portal.example';

const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

afterEach(() => {
  resetSignupDoorForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The signup door alone, as MUT-369 asked it. */
const fetchSignupOpen = async (...args: Parameters<typeof fetchDoors>) => (await fetchDoors(...args)).signup;

describe('fetchDoors (MUT-369, D1/D3)', () => {
  it('is open only when the server says signup: true', async () => {
    expect(await fetchSignupOpen(PORTAL, answer({ signup: true, recovery: true }))).toBe(true);
    expect(await fetchSignupOpen(PORTAL, answer({ signup: false, recovery: true }))).toBe(false);
  });

  it('reads the free Starter plan as on only when the server says starterPlan: true (MUT-731)', async () => {
    expect(await fetchDoors(PORTAL, answer({ signup: true, starterPlan: true }))).toEqual({ signup: true, starterPlan: true, emailReceipts: false, booksCheck: false });
    expect(await fetchDoors(PORTAL, answer({ signup: true, starterPlan: false }))).toEqual({ signup: true, starterPlan: false, emailReceipts: false, booksCheck: false });
    // A server from before 1.143.0 says nothing about it
    expect(await fetchDoors(PORTAL, answer({ signup: true, recovery: true }))).toEqual({ signup: true, starterPlan: false, emailReceipts: false, booksCheck: false });
    expect(await fetchDoors(PORTAL, answer({ signup: true, starterPlan: 'yes' }))).toEqual({ signup: true, starterPlan: false, emailReceipts: false, booksCheck: false });
    expect(await fetchDoors(PORTAL, answer({ signup: true, starterPlan: true }, 500))).toEqual({ signup: false, starterPlan: false, emailReceipts: false, booksCheck: false });
  });

  it('reads the Books check as published only when the server says booksCheck: true (MUT-1064)', async () => {
    expect(await fetchDoors(PORTAL, answer({ signup: true, booksCheck: true }))).toEqual({ signup: true, starterPlan: false, emailReceipts: false, booksCheck: true });
    expect(await fetchDoors(PORTAL, answer({ signup: true, booksCheck: 'yes' }))).toMatchObject({ booksCheck: false });
    expect(await fetchDoors(PORTAL, answer({ signup: true, booksCheck: true }, 500))).toMatchObject({ booksCheck: false });
  });

  it('reads receipts by email as open only when the server says emailReceipts: true (MUT-1080, stage 3)', async () => {
    expect(await fetchDoors(PORTAL, answer({ signup: true, emailReceipts: true }))).toEqual({ signup: true, starterPlan: false, emailReceipts: true, booksCheck: false });
    expect(await fetchDoors(PORTAL, answer({ signup: true, emailReceipts: 'yes' }))).toMatchObject({ emailReceipts: false, booksCheck: false });
    expect(await fetchDoors(PORTAL, answer({ signup: true, emailReceipts: true }, 500))).toMatchObject({ emailReceipts: false, booksCheck: false });
  });

  it('asks the portal origin for the doors', async () => {
    const fetchFn = answer({ signup: true, recovery: true });
    await fetchSignupOpen(PORTAL, fetchFn);
    expect(fetchFn).toHaveBeenCalledWith(`${PORTAL}/v1/self-service`, expect.anything());
  });

  it('reads closed on anything but a clear yes: an error status, a bad body, a wrong shape, a network failure', async () => {
    expect(await fetchSignupOpen(PORTAL, answer({ signup: true }, 500))).toBe(false);
    expect(await fetchSignupOpen(PORTAL, vi.fn(async () => new Response('not json', { status: 200 })))).toBe(false);
    expect(await fetchSignupOpen(PORTAL, answer({ signup: 'yes' }))).toBe(false);
    expect(await fetchSignupOpen(PORTAL, answer(null))).toBe(false);
    expect(await fetchSignupOpen(PORTAL, vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))).toBe(false);
  });

  it(`reads closed when the server takes longer than ${SIGNUP_DOOR_TIMEOUT_MS} ms`, async () => {
    vi.useFakeTimers();
    const slow = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    const result = fetchSignupOpen(PORTAL, slow);
    await vi.advanceTimersByTimeAsync(SIGNUP_DOOR_TIMEOUT_MS);
    expect(await result).toBe(false);
  });

  it('stays a CORS-simple request: no credentials, no custom headers, never cached (D17)', async () => {
    const fetchFn = answer({ signup: true, recovery: true });
    await fetchSignupOpen(PORTAL, fetchFn);
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.credentials).toBe('omit');
    expect(init.cache).toBe('no-store');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.headers).toBeUndefined();
  });
});

describe('doorsOnce', () => {
  it('asks once per page load, however many parts want the answer', async () => {
    const fetchFn = answer({ signup: true, recovery: true });
    await Promise.all([doorsOnce(PORTAL, fetchFn), doorsOnce(PORTAL, fetchFn)]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe('signupHref', () => {
  it('opens the portal signup page in the page language', () => {
    expect(signupHref(PORTAL, 'en')).toBe(`${PORTAL}/signup?lang=en`);
    expect(signupHref(PORTAL, 'ar')).toBe(`${PORTAL}/signup?lang=ar`);
  });
});

describe('useLandingDoors', () => {
  const useSignupUrl = (language: 'en' | 'ar') => useLandingDoors(language).signupUrl;

  it('is null with no portal URL (tests, desktop) and asks nothing', () => {
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    const { result } = renderHook(() => useSignupUrl('en'));
    expect(result.current).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('is null until the server says open, then the signup link in the page language', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', answer({ signup: true, recovery: true }));
    const { result, rerender } = renderHook(({ language }) => useSignupUrl(language), { initialProps: { language: 'ar' as 'ar' | 'en' } });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe(`${PORTAL}/signup?lang=ar&from=home&site_lang=ar&ref_kind=direct`));
    act(() => rerender({ language: 'en' }));
    expect(result.current).toBe(`${PORTAL}/signup?lang=en&from=home&site_lang=en&ref_kind=direct`);
  });

  it('stays null while signup is closed', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    const fetchFn = answer({ signup: false, recovery: true });
    vi.stubGlobal('fetch', fetchFn);
    const { result } = renderHook(() => useSignupUrl('en'));
    await waitFor(() => expect(fetchFn).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current).toBeNull();
  });

  it('says Starter only while signup is open and the server has the free plan on', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', answer({ signup: true, starterPlan: true }));
    const { result } = renderHook(() => useLandingDoors('en'));
    expect(result.current.starter).toBe(false);
    await waitFor(() => expect(result.current).toEqual({ signupUrl: `${PORTAL}/signup?lang=en&from=home&site_lang=en&ref_kind=direct`, starter: true, emailReceipts: false, booksCheck: false }));
  });

  it('never says Starter while signup is closed, since nobody could sign up for it', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    const fetchFn = answer({ signup: false, starterPlan: true });
    vi.stubGlobal('fetch', fetchFn);
    const { result } = renderHook(() => useLandingDoors('en'));
    await waitFor(() => expect(fetchFn).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current).toEqual({ signupUrl: null, starter: false, emailReceipts: false, booksCheck: false });
  });

  it('says receipts by email is open on its own door, signup open or not (MUT-1080)', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', answer({ signup: false, emailReceipts: true }));
    const { result } = renderHook(() => useLandingDoors('en'));
    expect(result.current.emailReceipts).toBe(false);
    await waitFor(() => expect(result.current).toEqual({ signupUrl: null, starter: false, emailReceipts: true, booksCheck: false }));
  });

  it('says the Books check is published on its own door, signup open or not (MUT-1064)', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', answer({ signup: false, booksCheck: true }));
    const { result } = renderHook(() => useLandingDoors('en'));
    expect(result.current.booksCheck).toBe(false);
    await waitFor(() => expect(result.current).toEqual({ signupUrl: null, starter: false, emailReceipts: false, booksCheck: true }));
  });
});

describe('MUT-2266 site links carry the page and the visit', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetSignupDoorForTests();
  });

  it('a tool page in Hebrew, visited from ChatGPT with our campaign: enums only, the site language as site_lang', () => {
    const referrer = vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://chatgpt.com/c/abc?q=private');
    window.history.replaceState(null, '', '/he/tools/vat-calculator?utm_campaign=mutaba3a-site-tool&utm_source=chatgpt.com');
    const href = withVisitAcquisition(`${PORTAL}/signup?lang=en`, { from: 'tool', tool: 'vat', lang: 'he' }, 'en');
    expect(href).toBe(`${PORTAL}/signup?lang=en&from=tool&tool=vat&site_lang=he&ref_kind=ai&ai_source=chatgpt&utm_campaign=mutaba3a-site-tool`);
    expect(href).not.toContain('private');
    referrer.mockRestore();
    window.history.replaceState(null, '', '/');
  });

  it('useLandingDoors takes the page it sits on', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', answer({ signup: true }));
    const { result } = renderHook(() => useLandingDoors('ar', { from: 'help' }));
    await waitFor(() => expect(result.current.signupUrl).toBe(`${PORTAL}/signup?lang=ar&from=help&site_lang=ar&ref_kind=direct`));
  });
});
