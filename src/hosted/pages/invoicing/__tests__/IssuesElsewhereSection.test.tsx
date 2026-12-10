import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler, openProfileSheet } from '../../../__tests__/harness';
import type { HostedProfile, IssuingSetup } from '../../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1296 (P13–P16, P19): «I issue my invoices in another program» on You › Profiles › Invoicing, the page around it
 * while on, the way in when only the invoice inbox serves the profile, and the Arabic page.
 */

const TOGGLE = 'I issue my invoices in another program';
const SETUP_PATH = `/p/${ORG_A}/you/invoicing`;
const SETUP: IssuingSetup = {
  steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' },
  canIssue: true,
  missing: [],
  introSeen: false,
  hasLogo: false,
  hasSignature: false,
  hasStamp: false,
  country: 'IL',
  countryLocked: false,
  liveJurisdictions: ['IL'],
};
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, version: 1 };

const shop = (over: Partial<HostedProfile> = {}) => profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', version: 4, issuesInvoicesElsewhere: false, ...over });
const meOf = (p: HostedProfile, features: string[] = ['invoicing'], locale: 'en' | 'ar' = 'en') => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, ...features] } }))(me([p], locale));

function portal(path: string, p: HostedProfile, routes: Record<string, Handler> = {}, features?: string[]) {
  let current = p;
  const api = stubApi({
    'GET /v1/me': () => ok(meOf(current, features)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/counters': () => ok({ counters: [] }),
    [`PATCH /v1/profiles/${ORG_A}`]: (request) => {
      current = { ...current, ...(request.body as Partial<HostedProfile>), version: current.version + 1 };
      return ok({ profile: current });
    },
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const patches = (api: ReturnType<typeof stubApi>) => api.calls.filter((c) => c.method === 'PATCH' && c.url.pathname === `/v1/profiles/${ORG_A}`);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('MUT-1296: the switch on the invoicing setup page (P13)', () => {
  it('shows the profile’s value in the Invoices group', async () => {
    portal(SETUP_PATH, shop({ issuesInvoicesElsewhere: true }));
    expect(await screen.findByRole('switch', { name: TOGGLE })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('region', { name: 'Invoices' })).toBeInTheDocument();
  });

  it('turning it on sends PATCH { issuesInvoicesElsewhere: true } at the profile’s version, and the answer takes over /v1/me', async () => {
    const { api, user } = portal(SETUP_PATH, shop());
    const toggle = await screen.findByRole('switch', { name: TOGGLE });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    await waitFor(() => expect(patches(api)).toHaveLength(1));
    expect(patches(api)[0].body).toEqual({ issuesInvoicesElsewhere: true });
    expect(patches(api)[0].headers.get('If-Match')).toBe('4');
    await waitFor(() => expect(screen.getByRole('switch', { name: TOGGLE })).toHaveAttribute('aria-checked', 'true'));
  });

  it('a failure keeps the saved value, says so and reads /v1/me again', async () => {
    const { api, user } = portal(SETUP_PATH, shop(), { [`PATCH /v1/profiles/${ORG_A}`]: () => fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH', currentVersion: 5 }) });
    await user.click(await screen.findByRole('switch', { name: TOGGLE }));
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: TOGGLE })).toHaveAttribute('aria-checked', 'false');
    await waitFor(() => expect(api.count('GET /v1/me')).toBeGreaterThanOrEqual(2));
  });

  it('someone who doesn’t own the profile has no Invoicing section (MUT-1657): the address falls back to Details', async () => {
    const { router } = portal(SETUP_PATH, shop({ owned: false, issuesInvoicesElsewhere: true }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/profiles/${ORG_A}`));
    expect(screen.queryByRole('switch', { name: TOGGLE })).toBeNull();
  });
});

describe('MUT-1296: the page while on (P14)', () => {
  it('on: no intro and no letterhead steps; the uniform file stays when business details exist', async () => {
    portal(SETUP_PATH, shop({ issuesInvoicesElsewhere: true }));
    expect(await screen.findByRole('heading', { name: 'Uniform file (מבנה אחיד)' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Issuing documents from MTB3A' })).toBeNull();
    expect(screen.queryByTestId('setup-progress')).toBeNull();
  });

  it('on without business details: the switch alone', async () => {
    portal(SETUP_PATH, shop({ issuesInvoicesElsewhere: true }), { 'GET /v1/issuer': () => fail(404, 'NOT_FOUND') });
    expect(await screen.findByRole('switch', { name: TOGGLE })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Uniform file (מבנה אחיד)' })).toBeNull());
    expect(screen.queryByTestId('setup-progress')).toBeNull();
  });

  it('off: the intro (first visit) and then the workspace, as before', async () => {
    portal(SETUP_PATH, shop(), { 'GET /v1/issuing/setup': () => ok({ ...SETUP, introSeen: true }) });
    expect(await screen.findByTestId('setup-progress')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: TOGGLE })).toHaveAttribute('aria-checked', 'false');
  });
});

describe('MUT-1296: reaching the page without invoicing (P15)', () => {
  const INBOX = { 'GET /v1/issuing/setup': () => fail(404, 'NOT_FOUND'), 'GET /v1/income-invoices/counts': () => ok({ toReview: 2, reading: 0 }) };

  it('invoicing off, the inbox on: the switch alone, no redirect', async () => {
    const { router } = portal(SETUP_PATH, shop(), INBOX, ['invoice_inbox']);
    expect(await screen.findByRole('switch', { name: TOGGLE })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/profiles/${ORG_A}/invoicing`);
    expect(screen.queryByTestId('setup-progress')).toBeNull();
  });

  it('neither: back to the profile', async () => {
    const { router } = portal(SETUP_PATH, shop(), { 'GET /v1/issuing/setup': () => fail(404, 'NOT_FOUND') }, []);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/profiles/${ORG_A}`));
  });
});

describe('MUT-1296: the way in from the profile chip’s sheet (P16)', () => {
  const INBOX = { 'GET /v1/issuing/setup': () => fail(404, 'NOT_FOUND'), 'GET /v1/income-invoices/counts': () => ok({ toReview: 0, reading: 0 }) };

  it('shows with the inbox only, and says «In another system» while on', async () => {
    const { user } = portal(`/p/${ORG_A}`, shop({ issuesInvoicesElsewhere: true }), INBOX, ['invoice_inbox']);
    await openProfileSheet(user);
    const row = await screen.findByRole('link', { name: /^Invoicing/ });
    expect(row).toHaveTextContent('In another system');
  });

  it('is not there with neither invoicing nor the inbox', async () => {
    const { user } = portal(`/p/${ORG_A}`, shop(), { 'GET /v1/issuing/setup': () => fail(404, 'NOT_FOUND') }, []);
    await openProfileSheet(user);
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Invoicing/ })).toBeNull();
  });
});

describe('MUT-1296: Arabic (P19)', () => {
  it('the setup page reads right to left with the Arabic switch', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    stubApi({
      'GET /v1/me': () => ok(meOf(shop({ issuesInvoicesElsewhere: true }), ['invoicing'], 'ar')),
      ...emptyProfileRoutes(),
      'GET /v1/issuing/setup': () => ok(SETUP),
      'GET /v1/issuer': () => ok(ISSUER),
    });
    renderPortal(SETUP_PATH);
    expect(await screen.findByRole('switch', { name: 'أُصدر فواتيري من برنامج آخر' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('region', { name: 'الفواتير' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });
});

describe('MUT-1297: the copies address under the switch', () => {
  const COPIES = 'Copies address';
  const withCopies = ['invoicing', 'invoice_inbox', 'invoice_copies'];

  it('links to Income › Invoices with its drawer open while the switch is on', async () => {
    portal(SETUP_PATH, shop({ issuesInvoicesElsewhere: true }), {}, withCopies);
    expect(await screen.findByRole('link', { name: COPIES })).toHaveAttribute('href', `/p/${ORG_A}/owed/invoices?copies=1`);
  });

  it.each<[string, Partial<HostedProfile>, string[]]>([
    ['the switch off', { issuesInvoicesElsewhere: false }, withCopies],
    ['no invoice_copies in /v1/me', { issuesInvoicesElsewhere: true }, ['invoicing', 'invoice_inbox']],
  ])('is not there with %s', async (_name, over, features) => {
    portal(SETUP_PATH, shop(over), {}, features);
    await screen.findByRole('switch', { name: TOGGLE });
    expect(screen.queryByRole('link', { name: COPIES })).toBeNull();
  });
});
