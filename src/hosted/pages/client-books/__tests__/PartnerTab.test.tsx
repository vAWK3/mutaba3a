import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats, PartnerView } from '../../../api/client';
import { emptyProfileRoutes, fail, locationOf, me, never, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const tracked = vi.hoisted(() => ({ viewed: vi.fn(), copied: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()),
  trackPartnerPageViewed: tracked.viewed,
  trackPartnerLinkCopied: tracked.copied,
}));

/**
 * MUT-583 (design A refined): Client books' Partner tab. Tabs only for partners (`?view=partner` falls back to Clients
 * for anyone else), the terms gate and the updated-terms gate, the link card (copy on the button, clipboard blocked,
 * share and its fallback, the QR view with Download QR), single-select chips (Signed up = All), named vs others, the
 * empty state's art slot, the 400 ms skeleton, and the "Via your link" badge on the Clients tab.
 */
const VERSION = '2026-12-02';
const CAFE = '11111111-1111-4111-8111-111111111111';
const TRIAL = '22222222-2222-4222-8222-222222222222';
const GONE = '33333333-3333-4333-8333-333333333333';
const LINK = { code: '7K3QW9XH2M', url: 'https://app.example.test/join/7K3QW9XH2M', qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="7" height="7"/></svg>' };

const accepted = (over: Partial<PartnerView> = {}): PartnerView => ({
  termsAccepted: true,
  termsVersion: VERSION,
  acceptedTermsVersion: VERSION,
  termsFinal: true,
  link: LINK,
  counts: { signedUp: 5, inTrial: 1, payingNow: 1, everPaid: 2, stopped: 1 },
  named: [
    { profileId: CAFE, name: 'Café Yafa', status: 'paying', everPaid: true, joinedAt: '2026-11-03T09:00:00.000Z' },
    { profileId: TRIAL, name: 'Trial Co', status: 'inTrial', everPaid: false, joinedAt: '2026-11-20T09:00:00.000Z' },
    { profileId: GONE, name: 'Gone Co', status: 'stopped', everPaid: true, joinedAt: '2026-09-10T09:00:00.000Z' },
  ],
  othersCount: 2,
  ...over,
});
const notAccepted = (acceptedTermsVersion: string | null = null, termsFinal = true): PartnerView => ({ termsAccepted: false, termsVersion: VERSION, acceptedTermsVersion, termsFinal });

const book = (profileId: string, name: string, viaPartnerLink: boolean): AccountantClientWithStats =>
  ({
    profileId, name, ownerName: `${name} Owner`, sharedSince: '2026-11-01T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null,
    entriesThisMonth: 0, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, viaPartnerLink,
  }) as AccountantClientWithStats;

function partnerMe(partner = true) {
  const m = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  return partner ? { ...m, user: { ...m.user, partner: true as const } } : m;
}

function open(path = '/client-books?view=partner', routes: Record<string, Handler> = {}, partner = true) {
  const api = stubApi({
    'GET /v1/me': () => ok(partnerMe(partner)),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [book(CAFE, 'Café Yafa', true), book(TRIAL, 'Made Co', false)] }),
    'GET /v1/accountant/customers': () => fail(403, 'ACCOUNTANT_NOT_APPROVED'),
    'GET /v1/clients/vat-periods': () => ok({ items: [] }),
    'GET /v1/partner': () => ok(accepted()),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const matchMediaFor = (phone: boolean) => (query: string) => ({ matches: query.includes('reduce') || (phone && query.includes('max-width')), media: query, addEventListener: () => {}, removeEventListener: () => {} });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', matchMediaFor(false));
  vi.stubGlobal('__TERMS_URL__', 'https://example.test/terms');
  tracked.viewed.mockClear();
  tracked.copied.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('tabs (AC1)', () => {
  it('a partner sees Clients · n | Partner; the Partner tab lives in the URL', async () => {
    const { user, router } = open('/client-books');
    const tabs = await screen.findByRole('tablist', { name: 'Client books' });
    await within(tabs).findByRole('tab', { name: /Clients\s*·\s*2/ });
    await user.click(within(tabs).getByRole('tab', { name: 'Partner' }));
    await waitFor(() => expect(locationOf(router)).toBe('/client-books?view=partner'));
    expect(await screen.findByTestId('partner-tab')).toBeInTheDocument();
    expect(within(tabs).getByRole('tab', { name: 'Partner' })).toHaveAttribute('aria-selected', 'true');
  });

  it('anyone else has no tabs, and ?view=partner shows the Clients desk without reading /v1/partner', async () => {
    const { api } = open('/client-books?view=partner', {}, false);
    await screen.findByRole('table', { name: 'Client books' });
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(api.count('GET /v1/partner')).toBe(0);
  });

  it('counts the page view once', async () => {
    open();
    await screen.findByTestId('partner-tab');
    expect(tracked.viewed).toHaveBeenCalledTimes(1);
  });
});

describe('terms (AC2)', () => {
  it('first visit: the terms card, then the link card once he accepts', async () => {
    let view = notAccepted();
    const { user, api } = open('/client-books?view=partner', {
      'GET /v1/partner': () => ok(view),
      'POST /v1/partner/terms': () => {
        view = accepted();
        return ok({ termsVersion: VERSION });
      },
    });
    const card = await screen.findByTestId('partner-terms');
    expect(card).toHaveTextContent('Partner terms');
    expect(card).toHaveTextContent('Version of December 2026');
    expect(within(card).getByRole('link', { name: 'Read the terms' })).toHaveAttribute('href', 'https://example.test/partner-terms?lang=en');
    expect(screen.queryByTestId('partner-link')).not.toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'I accept the terms' }));
    expect(await screen.findByTestId('partner-link')).toBeInTheDocument();
    expect(api.calls.find((c) => c.method === 'POST')?.body).toMatchObject({ termsVersion: VERSION, locale: 'en' });
  });

  it('a new version says "Updated terms" and hides the link until he accepts again', async () => {
    open('/client-books?view=partner', { 'GET /v1/partner': () => ok(notAccepted('2026-06-01')) });
    expect(await screen.findByTestId('partner-terms')).toHaveTextContent('Updated terms');
    expect(screen.queryByTestId('partner-link')).not.toBeInTheDocument();
  });

  it('MUT-1065: while the terms are a draft, the card says they are not in force and offers no Accept', async () => {
    open('/client-books?view=partner', { 'GET /v1/partner': () => ok(notAccepted(null, false)) });
    const card = await screen.findByTestId('partner-terms');
    expect(card).toHaveTextContent('Not in force yet');
    expect(within(card).queryByRole('button', { name: 'I accept the terms' })).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Read the terms' })).toBeInTheDocument();
  });

  it('a failed save brings the button back with "Not saved. Try again."', async () => {
    const { user } = open('/client-books?view=partner', { 'GET /v1/partner': () => ok(notAccepted()), 'POST /v1/partner/terms': () => fail(500, 'INTERNAL') });
    await user.click(await screen.findByRole('button', { name: 'I accept the terms' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. Try again.');
    expect(screen.getByRole('button', { name: 'I accept the terms' })).toBeEnabled();
  });
});

describe('the link card (AC3)', () => {
  it('Copy link confirms on the button and announces it; method copy', async () => {
    const writeText = vi.fn(async () => {});
    const { user } = open();
    // userEvent.setup() (in renderPortal) installs its own clipboard, so the test's goes in after it.
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText }, platform: 'Win32' });
    await user.click(await screen.findByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith(LINK.url);
    expect(await screen.findByRole('button', { name: '✓ Copied' })).toBeInTheDocument();
    expect(tracked.copied).toHaveBeenCalledWith('copy');
  });

  it('clipboard blocked: the URL is selected and the button says Press Ctrl+C', async () => {
    const { user } = open();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) }, platform: 'Win32' });
    await user.click(await screen.findByRole('button', { name: 'Copy link' }));
    expect(await screen.findByRole('button', { name: 'Press Ctrl+C' })).toBeInTheDocument();
    expect(tracked.copied).not.toHaveBeenCalled();
  });

  it('desktop: Copy message copies the ready message (MTB3A in English) with the link', async () => {
    const writeText = vi.fn(async () => {});
    const { user } = open();
    // userEvent.setup() (in renderPortal) installs its own clipboard, so the test's goes in after it.
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText }, platform: 'MacIntel' });
    await user.click(await screen.findByRole('button', { name: 'Copy message' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('MTB3A'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(LINK.url));
  });

  it('375: Share opens the share sheet with the message; without navigator.share it falls back to Copy message', async () => {
    vi.stubGlobal('matchMedia', matchMediaFor(true));
    const share = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, share, clipboard: { writeText: vi.fn(async () => {}) } });
    const { user, unmount } = open();
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledWith({ text: expect.stringContaining(LINK.url) });
    await waitFor(() => expect(tracked.copied).toHaveBeenCalledWith('share'));
    unmount();

    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText: vi.fn(async () => {}) } });
    open();
    expect(await screen.findByRole('button', { name: 'Copy message' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
  });

  it('QR code opens full screen with Download QR; Esc closes it and focus returns to the button', async () => {
    const { user } = open();
    const qr = await screen.findByRole('button', { name: 'QR code' });
    await user.click(qr);
    const dialog = await screen.findByRole('dialog', { name: 'QR code' });
    expect(within(dialog).getByRole('button', { name: 'Download QR' })).toBeInTheDocument();
    expect(dialog.querySelector('svg')).not.toBeNull();
    expect(tracked.copied).toHaveBeenCalledWith('qr');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(qr).toHaveFocus();
  });
});

describe('counts and named clients (AC4, AC5)', () => {
  it('five chips with the server’s counts; Signed up is selected and lists everyone named, then "2 others"', async () => {
    open();
    const chips = await screen.findByRole('group', { name: 'Show' });
    for (const [label, n] of [['Signed up', 5], ['In trial', 1], ['Paying now', 1], ['Ever paid', 2], ['Stopped', 1]] as const) {
      expect(within(chips).getByRole('button', { name: new RegExp(`${label} ${n}`) })).toBeInTheDocument();
    }
    expect(within(chips).getByRole('button', { name: /Signed up/ })).toHaveAttribute('aria-pressed', 'true');
    const rows = screen.getAllByRole('link', { name: /Open/ });
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('Café Yafa'), expect.stringContaining('Trial Co'), expect.stringContaining('Gone Co')]);
    expect(screen.getByText('2 others')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('₪');
  });

  it('one chip at a time filters the list; "others" shows only under Signed up', async () => {
    const { user } = open();
    const chips = await screen.findByRole('group', { name: 'Show' });
    await user.click(within(chips).getByRole('button', { name: /Ever paid/ }));
    expect(within(chips).getByRole('button', { name: /Ever paid/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(chips).getByRole('button', { name: /Signed up/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('link', { name: /Open/ }).map((r) => r.textContent)).toEqual([expect.stringContaining('Café Yafa'), expect.stringContaining('Gone Co')]);
    expect(screen.queryByText('2 others')).not.toBeInTheDocument();
  });

  it('a named row opens the client’s book', async () => {
    const { user, router } = open();
    await user.click(await screen.findByRole('link', { name: /Café Yafa/ }));
    await waitFor(() => expect(locationOf(router)).toContain(`/client-books/${CAFE}`));
  });

  it('nobody yet: the empty state with the art slot and one line, no chips', async () => {
    open('/client-books?view=partner', { 'GET /v1/partner': () => ok(accepted({ counts: { signedUp: 0, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 }, named: [], othersCount: 0 })) });
    const empty = await screen.findByTestId('partner-empty');
    expect(empty).toHaveTextContent('No one has joined through your link yet');
    expect(screen.queryByRole('group', { name: 'Show' })).not.toBeInTheDocument();
  });

  it('loading shows skeleton rows only after 400 ms', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open('/client-books?view=partner', { 'GET /v1/partner': () => never() });
    await screen.findByRole('tablist');
    expect(screen.queryByLabelText(/Loading/)).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(await screen.findByLabelText(/Loading/)).toBeInTheDocument();
  });

  it('an error shows a banner with Retry', async () => {
    let calls = 0;
    const { user } = open('/client-books?view=partner', { 'GET /v1/partner': () => (++calls === 1 ? fail(500, 'INTERNAL') : ok(accepted())) });
    const alert = await screen.findByRole('alert');
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('partner-link')).toBeInTheDocument();
  });
});

describe('Via your link (Clients tab)', () => {
  it('only rows the server marks viaPartnerLink carry the badge', async () => {
    open('/client-books');
    const table = await screen.findByRole('table', { name: 'Client books' });
    const cafe = within(table).getAllByRole('row').find((r) => r.textContent?.includes('Café Yafa'))!;
    const made = within(table).getAllByRole('row').find((r) => r.textContent?.includes('Made Co'))!;
    expect(within(cafe).getByTestId('via-link')).toHaveTextContent('Via your link');
    expect(within(made).queryByTestId('via-link')).not.toBeInTheDocument();
  });
});
