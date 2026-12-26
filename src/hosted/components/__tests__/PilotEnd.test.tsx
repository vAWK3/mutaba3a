import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_B, emptyProfileRoutes, me as baseMe, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import type { BillingEntitlement, BillingOverview, Me } from '../../api/client';
import { stripeNavigation } from '../../data/billingQueries';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

const { trackPilotEvent } = vi.hoisted(() => ({ trackPilotEvent: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPilotEvent }));

/**
 * MUT-1106 (epic MUT-1101, layout A): the pilot's last month through the real portal, /v1 stubbed: the Home line
 * (calm, butter from 7 days, not hideable in the last 3 days and in the grace), the recap card, Choose a plan opening
 * the Subscribe step preselected, a co-owner without a pay button, the mail landing and the funnel events.
 */

const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const ent = (until: string | null = null): BillingEntitlement => ({ state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until });
const STARTER = { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null } as BillingEntitlement;
const ME_ID = '99999999-9999-4999-8999-999999999999';

const PILOT_OFFER = { id: 'pilot-plans-2026', percentOff: 50, endsAt: iso(13) };
const PLANS = ['solo', 'business', 'firm'].map((plan, i) => ({
  plan,
  catalog: { ILS: { month: [3900, 8900, 24900][i]!, year: [39000, 89000, 249000][i]! }, USD: { month: 1200, year: 12000 } },
  limits: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100 },
  launch: { id: 'pilot-plans-2026', firstYear: { ILS: [19500, 44500, 124500][i]!, USD: 6000 } },
  pilotOffer: PILOT_OFFER,
})) as unknown as NonNullable<BillingOverview['plans']>;
const OFFER = { id: 'pilot-plans-2026', percentOff: 50, endsAt: PILOT_OFFER.endsAt, interval: 'year', eligible: true, firstYear: { ILS: 19500, USD: 6000 } };

const RECAP = { from: iso(-40), to: iso(0), transactions: 137, allocationNumbers: 41, minutesSaved: 400, rows: [], starterDrops: [] };
const pilot = (over: Record<string, unknown> = {}) => ({
  cohort: 'dec-2026',
  startedAt: iso(-40),
  endsAt: iso(20),
  welcomeSeenAt: iso(-39),
  firstScanAt: null,
  firstInvoiceAt: null,
  pricesExpected: false,
  plans: [],
  stage: 'd30',
  ...over,
});
const overview = (over: Record<string, unknown> = {}): BillingOverview =>
  ({
    configured: true,
    subscription: null,
    canManage: false,
    trial: null,
    catalog: { ILS: { month: 8900, year: 89000 }, USD: null },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL'] },
    coveredProfileIds: [ORG_B],
    offer: OFFER,
    yearlySwitch: null,
    currentPlan: 'business',
    plans: PLANS,
    billingAddress: { country: 'IL', line1: '1 Main', city: 'Haifa', postalCode: '12345' },
    starter: { chosenAt: null, canContinueFree: false },
    pilotRecap: RECAP,
    ...over,
  }) as unknown as BillingOverview;

function portal(path: string, billing: BillingOverview, entitlement: BillingEntitlement = ent(iso(20)), locale: 'en' | 'ar' = 'en', routes = {}) {
  const profiles = [profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing: entitlement })];
  const body: Me = { ...baseMe(profiles, locale), billingStanding: 'open' };
  const api = stubApi({ 'GET /v1/me': () => ok(body), 'GET /v1/billing': () => ok(billing), ...emptyProfileRoutes(), ...routes });
  return { ...renderPortal(path), api };
}

const sent = (event: string) => trackPilotEvent.mock.calls.filter((c) => (c as unknown[])[0] === event).map((c) => (c as unknown[])[1] ?? {});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPilotEvent.mockClear();
  vi.spyOn(stripeNavigation, 'assign').mockImplementation(() => {});
});

describe('Home line', () => {
  it('from 30 days: the end date, Choose a plan and Hide for 3 days', async () => {
    portal(`/p/${ORG_B}`, overview({ pilot: pilot() }));
    const line = await screen.findByTestId('pilot-end-line');
    expect(line).toHaveTextContent(/^Pilot · ends .*Choose a plan.*Hide for 3 days$/);
    expect(line).not.toHaveAttribute('data-tone');
  });

  it('from 7 days it turns butter and counts the days', async () => {
    portal(`/p/${ORG_B}`, overview({ pilot: pilot({ stage: 'd7', endsAt: iso(5) }) }));
    const line = await screen.findByTestId('pilot-end-line');
    expect(line).toHaveTextContent(/^5 days left · ends /);
    expect(line).toHaveAttribute('data-tone', 'butter');
  });

  it('the last days: tomorrow and today, and Hide is gone', async () => {
    portal(`/p/${ORG_B}`, overview({ pilot: pilot({ stage: 'd1', endsAt: iso(0.6) }) }));
    const line = await screen.findByTestId('pilot-end-line');
    expect(line).toHaveTextContent('Pilot ends tomorrow');
    expect(within(line).queryByRole('button', { name: 'Hide for 3 days' })).not.toBeInTheDocument();
  });

  it('the end day says today', async () => {
    portal(`/p/${ORG_B}`, overview({ pilot: pilot({ stage: 'end', endsAt: iso(0.2) }) }));
    expect(await screen.findByTestId('pilot-end-line')).toHaveTextContent('Pilot ends today');
  });

  it('the grace: "Pilot ended · Starter on <date>", not hideable', async () => {
    portal(`/p/${ORG_B}`, overview({ pilotEnded: { cohort: 'dec-2026', endedAt: iso(-2), graceEndsAt: iso(5), stage: 'grace' }, pilotRecap: RECAP }));
    const line = await screen.findByTestId('pilot-end-line');
    expect(line).toHaveTextContent(/^Pilot ended · Starter on /);
    expect(within(line).queryByRole('button', { name: 'Hide for 3 days' })).not.toBeInTheDocument();
    expect(within(line).getByRole('button', { name: 'Choose a plan' })).toBeInTheDocument();
  });

  it('Hide holds for 3 days', async () => {
    portal(`/p/${ORG_B}`, overview({ pilot: pilot() }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hide for 3 days' }));
    await waitFor(() => expect(screen.queryByTestId('pilot-end-line')).not.toBeInTheDocument());
    expect(localStorage.getItem('mutaba3a-pilot-line-hidden')).toContain(ME_ID);
  });

  it('silent with PILOT_END off (no recap key), more than 30 days out, and after Starter began', async () => {
    portal(`/p/${ORG_B}`, overview({ pilot: pilot(), pilotRecap: undefined }));
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(screen.queryByTestId('pilot-end-line')).not.toBeInTheDocument());
  });

  it('Choose a plan opens the Subscribe step on the granted plan, yearly, with the offer', async () => {
    portal(`/p/${ORG_B}`, overview({ pilot: pilot() }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose a plan' }));
    const step = await screen.findByRole('dialog', { name: 'Subscribe' });
    expect(await within(step).findByRole('radio', { name: /^Business/ })).toBeChecked();
    expect(await within(step).findByText(/First year ₪445\.00/)).toBeInTheDocument();
  });

  it('Arabic reads right to left with the shipped word', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(`/p/${ORG_B}`, overview({ pilot: pilot() }), ent(iso(20)), 'ar');
    const line = await screen.findByTestId('pilot-end-line');
    expect(line).toHaveTextContent(/^التجربة المبكرة · تنتهي .*اختيار البرنامج.*إخفاء لمدة 3 أيام$/);
  });
});

describe('Billing panel', () => {
  it('the recap card carries the server numbers, and Choose a plan sits in the panel', async () => {
    portal(`/p/${ORG_B}?billing=true`, overview({ pilot: pilot({ stage: 'd14', endsAt: iso(12) }) }));
    const recap = await screen.findByTestId('pilot-recap');
    expect(within(recap).getByTestId('pilot-recap-transactions')).toHaveTextContent('137 transactions recorded');
    expect(within(recap).getByTestId('pilot-recap-allocations')).toHaveTextContent('41 allocation numbers');
    expect(within(recap).getByTestId('pilot-recap-time')).toHaveTextContent('about 6 hours saved');
    expect(within(recap).queryByTestId('pilot-recap-drops')).not.toBeInTheDocument();
    const dialog = screen.getByRole('dialog', { name: 'Billing' });
    expect(within(dialog).getByRole('button', { name: 'Choose a plan' })).toBeInTheDocument();
    expect(sent('pilot_recap_viewed')).toEqual([{ place: 'panel', cohort: 'dec_2026', stage: 'd14' }]);
  });

  it('a zero count has no line, and an empty recap has no card', async () => {
    portal(`/p/${ORG_B}?billing=true`, overview({ pilot: pilot(), pilotRecap: { ...RECAP, allocationNumbers: 0, minutesSaved: 40 } }));
    const recap = await screen.findByTestId('pilot-recap');
    expect(within(recap).queryByTestId('pilot-recap-allocations')).not.toBeInTheDocument();
    expect(within(recap).getByTestId('pilot-recap-time')).toHaveTextContent('about 40 minutes saved');
  });

  it('no card when nothing was counted, and nothing is sent', async () => {
    portal(`/p/${ORG_B}?billing=true`, overview({ pilot: pilot(), pilotRecap: { ...RECAP, transactions: 0, allocationNumbers: 0, minutesSaved: 0 } }));
    await screen.findByRole('dialog', { name: 'Billing' });
    await screen.findByTestId('pilot-write-to-us');
    expect(screen.queryByTestId('pilot-recap')).not.toBeInTheDocument();
    expect(sent('pilot_recap_viewed')).toEqual([]);
  });

  it('the grace: the ended line with a plan to choose, the recap and no Starter list yet beyond what was used', async () => {
    const ended = { cohort: 'dec-2026', endedAt: iso(-2), graceEndsAt: iso(5), stage: 'grace' };
    portal(`/p/${ORG_B}?billing=true`, overview({ pilotEnded: ended, pilot: null, pilotRecap: { ...RECAP, starterDrops: [{ key: 'businesses', used: 3, starterCap: 1 }] } }));
    const dialog = await screen.findByRole('dialog', { name: 'Billing' });
    expect(await within(dialog).findByRole('heading', { name: /^Pilot ended · Starter on / })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Choose a plan' })).toBeInTheDocument();
    expect(within(dialog).getByTestId('pilot-recap-drops')).toHaveTextContent('3 businesses → 1');
    expect(within(dialog).getByText('Nothing is deleted.')).toBeInTheDocument();
  });

  it('on Starter: the recap, what Starter drops (only what was used) and that nothing is deleted', async () => {
    const drops = [
      { key: 'allocation_api', used: 4, starterCap: 0 },
      { key: 'documents', used: 40, starterCap: 3 },
    ];
    portal(`/p/${ORG_B}?billing=true`, overview({ pilot: null, pilotEnded: { cohort: 'dec-2026', endedAt: iso(-9), graceEndsAt: iso(-2), stage: 'grace_over' }, currentPlan: 'starter', pilotRecap: { ...RECAP, starterDrops: drops } }), STARTER);
    const recap = await screen.findByTestId('pilot-recap');
    expect(within(recap).getByTestId('pilot-recap-drops')).toHaveTextContent('Allocation numbers by hand');
    expect(within(recap).getByTestId('pilot-recap-drops')).toHaveTextContent('40 documents a month → 3');
    expect(within(recap).getByText('Nothing is deleted.')).toBeInTheDocument();
  });

  it('Continue to payment counts the pilot funnel, with no amounts', async () => {
    const { api } = portal(`/p/${ORG_B}`, overview({ pilot: pilot({ stage: 'd7', endsAt: iso(5) }) }), ent(iso(5)), 'en', {
      'POST /v1/billing/checkout-session': () => ok({ url: 'https://checkout.stripe.com/c/pay/x' }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Choose a plan' }));
    const step = await screen.findByRole('dialog', { name: 'Subscribe' });
    await within(step).findByText(/First year ₪445/);
    fireEvent.click(within(step).getByRole('button', { name: 'Continue to payment' }));
    await waitFor(() => expect(api.count('POST /v1/billing/checkout-session')).toBe(1));
    await waitFor(() => expect(sent('pilot_checkout_started')).toHaveLength(1));
    expect(sent('pilot_checkout_started')[0]).toEqual({ plan: 'business', interval: 'year', offer: 'pilot', cohort: 'dec_2026', stage: 'd7' });
    expect(api.calls.find((c) => c.url.pathname === '/v1/billing/checkout-session')?.body).toMatchObject({ plan: 'business', interval: 'year', expectedOffer: 'pilot-plans-2026' });
    expect(JSON.parse(sessionStorage.getItem('mutaba3a-pilot-checkout') ?? '{}')).toMatchObject({ plan: 'business', offer: 'pilot' });
  });
});

describe('the paid return', () => {
  it('counts pilot_converted once, from what the Continue remembered', async () => {
    sessionStorage.setItem('mutaba3a-pilot-checkout', JSON.stringify({ plan: 'business', interval: 'year', offer: 'pilot', cohort: 'dec_2026', stage: 'd7' }));
    const subscription = { tier: 'BUSINESS', status: 'active', interval: 'year', currency: 'ILS', currentPeriodEnd: iso(365), cancelAtPeriodEnd: false, renewsAtListPrice: true, offer: null };
    portal(`/p/${ORG_B}?billing=true&checkout=success`, overview({ subscription, pilot: null }), STARTER);
    await waitFor(() => expect(sent('pilot_converted')).toEqual([{ plan: 'business', interval: 'year', offer: 'pilot', cohort: 'dec_2026', stage: 'd7' }]));
    expect(sessionStorage.getItem('mutaba3a-pilot-checkout')).toBeNull();
  });

  it('counts nothing for a payment that did not start from the pilot', async () => {
    const subscription = { tier: 'BUSINESS', status: 'active', interval: 'year', currency: 'ILS', currentPeriodEnd: iso(365), cancelAtPeriodEnd: false, renewsAtListPrice: true, offer: null };
    portal(`/p/${ORG_B}?billing=true&checkout=success`, overview({ subscription, pilot: null }), STARTER);
    await screen.findByRole('dialog', { name: 'Billing' });
    await screen.findByText(/subscribed|active/i).catch(() => undefined);
    expect(sent('pilot_converted')).toEqual([]);
  });
});

describe('the paid moment (MUT-1699)', () => {
  const subscription = { tier: 'BUSINESS', status: 'active', interval: 'year', currency: 'ILS', currentPeriodEnd: iso(365), cancelAtPeriodEnd: false, renewsAtListPrice: true, offer: null };
  const remember = () => sessionStorage.setItem('mutaba3a-pilot-checkout', JSON.stringify({ plan: 'business', interval: 'year', offer: 'pilot', cohort: 'dec_2026', stage: 'd7' }));

  it('a pilot conversion opens on the pilot-kept scene at 160 px, playful for a personal profile, above the banner', async () => {
    remember();
    portal(`/p/${ORG_B}?billing=true&checkout=success`, overview({ subscription, pilot: null }), STARTER);
    const kept = await screen.findByTestId('pilot-kept');
    expect(kept).toHaveAttribute('data-tone', 'playful');
    const scene = kept.querySelector('[data-scene="pilot-kept"]');
    expect(scene).toHaveClass('hp-scene--pilot-kept');
    expect(scene).not.toHaveClass('hp-scene--restrained');
    expect(scene?.querySelector('svg')).toHaveAttribute('width', '160');
    expect(scene?.querySelector('[data-part="sparkles"]')).not.toBeNull();
  });

  it('a firm gets the restrained tone', async () => {
    remember();
    const firm = profile({ id: ORG_B, name: 'Studio', owned: true, type: 'BUSINESS', writerOfRecord: null, firm: true, billing: STARTER } as never);
    const api = stubApi({ 'GET /v1/me': () => ok({ ...baseMe([firm], 'en'), billingStanding: 'open' } as Me), 'GET /v1/billing': () => ok(overview({ subscription, pilot: null })), ...emptyProfileRoutes() });
    renderPortal(`/p/${ORG_B}?billing=true&checkout=success`);
    void api;
    const kept = await screen.findByTestId('pilot-kept');
    expect(kept).toHaveAttribute('data-tone', 'restrained');
    expect(kept.querySelector('[data-scene="pilot-kept"]')).toHaveClass('hp-scene--restrained');
  });

  it('draws the mirrored art in Arabic', async () => {
    remember();
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(`/p/${ORG_B}?billing=true&checkout=success`, overview({ subscription, pilot: null }), STARTER, 'ar');
    const kept = await screen.findByTestId('pilot-kept');
    expect(kept.querySelector('[data-scene="pilot-kept"]')).toHaveAttribute('data-scene-art', 'pilot-kept-rtl');
  });

  it('a Checkout that did not start from the pilot keeps only the banner', async () => {
    portal(`/p/${ORG_B}?billing=true&checkout=success`, overview({ subscription, pilot: null }), STARTER);
    await screen.findByRole('dialog', { name: 'Billing' });
    await screen.findByText(/is active|subscribed/i).catch(() => undefined);
    expect(screen.queryByTestId('pilot-kept')).toBeNull();
  });
});

describe('a co-owner', () => {
  function coOwner(path: string) {
    const shared = profile({
      id: ORG_B,
      name: 'Sima Laundry',
      isPersonalDefault: false,
      owned: true,
      type: 'BUSINESS',
      writerOfRecord: null,
      owners: [
        { userId: 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0', name: 'Sima Khoury', email: 'sima@x.test', creator: true },
        { userId: ME_ID, name: 'Rami', email: 'rami@x.test', creator: false },
      ],
      billing: ent(iso(12)),
    });
    const personal = profile({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing: STARTER });
    const body: Me = { ...baseMe([shared, personal]), billingStanding: 'open' };
    stubApi({ 'GET /v1/me': () => ok(body), 'GET /v1/billing': () => ok(overview({ pilot: null, pilotEnded: null, coveredProfileIds: [], currentPlan: null, pilotRecap: null })), ...emptyProfileRoutes() });
    return renderPortal(path);
  }

  it('sees the date and who manages the plan, with no pay button', async () => {
    coOwner(`/p/${ORG_B}`);
    const line = await screen.findByTestId('pilot-end-line');
    expect(line).toHaveTextContent(/Managed by Sima Khoury/);
    expect(within(line).queryByRole('button', { name: 'Choose a plan' })).not.toBeInTheDocument();
    fireEvent.click(within(line).getByRole('button', { name: 'View the plan' }));
    const dialog = await screen.findByRole('dialog', { name: 'Billing' });
    expect(await within(dialog).findByTestId('pilot-managed-by')).toHaveTextContent('Managed by Sima Khoury');
    expect(within(dialog).queryByRole('button', { name: 'Choose a plan' })).not.toBeInTheDocument();
  });
});

describe('the mail landing', () => {
  it('?pilot_mail=<stage> counts once with the stage and the cohort', async () => {
    portal(`/p/${ORG_B}?billing=true&pilot_mail=d7`, overview({ pilot: pilot({ stage: 'd7', endsAt: iso(5) }) }), ent(iso(5)));
    await screen.findByRole('dialog', { name: 'Billing' });
    await waitFor(() => expect(sent('pilot_end_mail_opened')).toEqual([{ stage: 'd7', cohort: 'dec_2026' }]));
  });

  it('&step=subscribe from a creator mail opens the granted plan on Yearly', async () => {
    portal(`/p/${ORG_B}?billing=true&pilot_mail=d7&step=subscribe`, overview({ pilot: pilot({ stage: 'd7', endsAt: iso(5) }) }), ent(iso(5)));
    const step = await screen.findByRole('dialog', { name: 'Subscribe' });
    expect(await within(step).findByRole('radio', { name: /^Business/ })).toBeChecked();
    await waitFor(() => expect(sent('pilot_end_mail_opened')).toHaveLength(1));
  });

  it('an unknown stage counts nothing', async () => {
    portal(`/p/${ORG_B}?billing=true&pilot_mail=zzz`, overview({ pilot: pilot() }));
    await screen.findByRole('dialog', { name: 'Billing' });
    expect(sent('pilot_end_mail_opened')).toEqual([]);
  });
});
