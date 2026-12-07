import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { fail, ok, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { setMode } from '../../../session/mode';

/**
 * MUT-365: the /signup plan picker under the form. Prices are the server's (GET /v1/plans), before VAT, with the one
 * VAT line; the chosen paid plan rides the sign-up as `wantedPlan`. No prices, no picker.
 */

const LIMITS = { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100, members: 0 };
const LAUNCH = { id: 'launch-plans-2026', percentOff: 50, endsAt: '2027-02-21T21:59:00.000Z' };
function plans({ launch = true }: { launch?: boolean } = {}) {
  return {
    plans: [
      { plan: 'starter', limits: { ...LIMITS, documentsPerMonth: 3, scansPerMonth: 12 }, scheduled: [], prices: null, launch: null },
      { plan: 'solo', limits: LIMITS, scheduled: [], prices: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } }, launch: launch ? { ...LAUNCH, firstYear: { ILS: 19500, USD: 6000 } } : null },
      { plan: 'business', limits: { ...LIMITS, businesses: 3, partners: 2 }, scheduled: [], prices: { ILS: { month: 8900, year: 89000 }, USD: { month: 2700, year: 27000 } }, launch: launch ? { ...LAUNCH, firstYear: { ILS: 44500, USD: 13500 } } : null },
      { plan: 'firm', limits: { ...LIMITS, businesses: 6, partners: 2, members: 5 }, scheduled: [], prices: { ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } }, launch: launch ? { ...LAUNCH, firstYear: { ILS: 124500, USD: 37500 } } : null },
    ],
  };
}
const SIGNUP = 'POST /v1/signups';
const routes = (extra: Record<string, Handler> = {}) => ({
  'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
  'GET /v1/self-service': () => ok({ signup: true, recovery: true }),
  'GET /v1/plans': () => ok(plans()),
  [SIGNUP]: () => ok({ status: 'sent' }, 202),
  ...extra,
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  setMode('local');
  // Israel's zone: the prices open in shekels.
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Asia/Jerusalem' } as Intl.ResolvedDateTimeFormatOptions);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function open(path = '/signup', extra: Record<string, Handler> = {}) {
  fakeTurnstile();
  const api = stubApi(routes(extra));
  const view = renderPortal(path);
  const picker = await screen.findByRole('radiogroup', { name: 'Plan' });
  return { ...view, api, picker };
}

describe('/signup plan picker', () => {
  it('opens on Yearly with the launch offer: the band, the first-year price, monthly × 12 struck, the renewal, and the VAT line', async () => {
    const { picker } = await open();
    expect(screen.getByText('50% off your first year')).toBeInTheDocument();
    expect(screen.getByText(/until (21 February 2027|February 21, 2027)/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Yearly/ })).toBeChecked();
    const solo = within(picker).getByRole('radio', { name: /Solo/ }).closest('label')!;
    expect(within(solo).getByText('₪195')).toBeInTheDocument();
    expect(within(solo).getByText('₪468').tagName).toBe('S');
    expect(within(solo).getByText('Then ₪390 a year')).toBeInTheDocument();
    expect(within(solo).getByText('Recommended')).toBeInTheDocument();
    expect(screen.getByText('These prices do not include VAT')).toBeInTheDocument();
    expect(screen.queryByText(/\+ VAT|18%/)).not.toBeInTheDocument();
  });

  it('without the launch offer, Yearly shows the plain yearly saving', async () => {
    const { picker } = await open('/signup', { 'GET /v1/plans': () => ok(plans({ launch: false })) });
    const solo = within(picker).getByRole('radio', { name: /Solo/ }).closest('label')!;
    expect(within(solo).getByText('₪390')).toBeInTheDocument();
    expect(within(solo).getByText('Save 16%')).toBeInTheDocument();
    expect(screen.queryByText(/off your first year/)).not.toBeInTheDocument();
  });

  it('Monthly shows monthly prices and no saving; $ switches the currency', async () => {
    const { picker, user } = await open();
    await user.click(screen.getByRole('radio', { name: 'Monthly' }));
    const business = within(picker).getByRole('radio', { name: /Business/ }).closest('label')!;
    expect(within(business).getByText('₪89')).toBeInTheDocument();
    expect(within(business).queryByText(/Save|first year/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '$' }));
    expect(within(business).getByText('$27')).toBeInTheDocument();
  });

  it('opens on Starter; picking a paid plan names it on the button and sends it with the sign-up', async () => {
    const { picker, user, api } = await open();
    expect(within(picker).getByRole('radio', { name: /Starter/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    await user.click(within(picker).getByRole('radio', { name: /Business/ }));
    await user.type(screen.getByLabelText('Email'), 'rana@studio.example');
    await user.click(screen.getByRole('button', { name: 'Continue with Business' }));
    await screen.findByRole('heading', { level: 1, name: 'Check your email' });
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === SIGNUP)?.body).toMatchObject({ email: 'rana@studio.example', wantedPlan: { plan: 'business', period: 'year' } });
  });

  it('opens on the plan and period from the link (the website’s Choose)', async () => {
    const { picker } = await open('/signup?plan=firm&period=month');
    expect(within(picker).getByRole('radio', { name: /Firm/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Monthly' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Continue with Firm' })).toBeInTheDocument();
  });

  it('Starter sends no plan', async () => {
    const { user, api } = await open();
    await user.type(screen.getByLabelText('Email'), 'rana@studio.example');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { level: 1, name: 'Check your email' });
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === SIGNUP)?.body).not.toHaveProperty('wantedPlan');
  });

  it('shows no picker when the prices cannot be read', async () => {
    fakeTurnstile();
    stubApi(routes({ 'GET /v1/plans': () => fail(500, 'INTERNAL') }));
    renderPortal('/signup');
    await screen.findByLabelText('Email');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('radiogroup', { name: 'Plan' })).not.toBeInTheDocument();
    expect(screen.queryByText('These prices do not include VAT')).not.toBeInTheDocument();
  });
});
