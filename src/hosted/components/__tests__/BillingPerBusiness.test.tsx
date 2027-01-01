import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, me, ok, openProfileSheet, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { BillingOverview, BusinessBill, Me } from '../../api/client';
import * as identityPage from '../../pages/auth/identity/identityPage';
import { billNavigation } from '../../pages/profile/billPage';

vi.mock('../../pages/auth/identity/identityPage', { spy: true });

/** MUT-2630 / MUT-2634 (wireframe A): a paid business is made, bought and billed on its own. */

const overview = {
  configured: true,
  subscription: null,
  canManage: false,
  trial: null,
  catalog: { ILS: null, USD: null },
  countries: { consumer: [], consumerEverywhere: true, customTaxId: [] },
  coveredProfileIds: [],
  offer: null,
  yearlySwitch: null,
  currentPlan: 'starter',
  plans: [{ plan: 'solo', catalog: { ILS: { month: 3900, year: 42900 }, USD: null }, limits: { businesses: 1, partners: 0, documentsPerMonth: 100, scansPerMonth: 200 } }],
  billingAddress: null,
} as unknown as BillingOverview;

const personal = profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null });
const free = profile({ id: ORG_A, name: 'Rana Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });

function person(payPerBusiness: boolean): Me {
  const base = me([personal, free], 'en');
  return { ...base, limits: { ownedProfiles: 2, maxOwnedProfiles: 2, businesses: { owned: 1, cap: 1, plan: 'starter', ...(payPerBusiness ? { payPerBusiness: true as const } : {}) } } };
}

const studio: BusinessBill = {
  profileId: ORG_A,
  name: 'Rana Studio',
  plan: 'solo',
  readOnly: false,
  billPage: true,
  line: { interval: 'month', amountMinor: 3900, totalMinor: 4602, currency: 'ILS', renewsOn: '2027-02-01' },
  meters: [{ meter: 'documents', used: 42, limit: 100 }],
  staffLimit: null,
  packs: [{ pack: 'documents', quantity: 0, priceMinor: 1900, currency: 'ILS', interval: 'month', many: false }],
};

function portal(path: string, mine: Me, routes: Record<string, Handler> = {}) {
  const api = stubApi({ 'GET /v1/me': () => ok(mine), 'GET /v1/billing': () => ok(overview), ...emptyProfileRoutes(), ...routes });
  return { ...renderPortal(path), api };
}

const assign = vi.fn();
beforeEach(() => {
  assign.mockReset();
  vi.spyOn(billNavigation, 'assign').mockImplementation(assign);
});

describe('a second business is made to be bought (MUT-2630)', () => {
  it('New profile is live at the cap, shows the price, sends billedSeparately and opens the bill page', async () => {
    const created = profile({ id: '33333333-3333-4333-8333-333333333333', name: 'Office', owned: true, type: 'BUSINESS', writerOfRecord: null });
    const { user, api } = portal(`/p/${ORG_A}`, person(true), { 'POST /v1/profiles': () => ok(created, 201) });
    await openProfileSheet(user);
    await user.click(await screen.findByRole('button', { name: /(New profile|Add business)$/ }));
    const drawer = await screen.findByRole('dialog', { name: 'New profile' });
    expect(within(drawer).getByText('Your free business: Rana Studio')).toBeInTheDocument();
    await user.click(await within(drawer).findByRole('radio', { name: 'Yearly' }));
    await user.type(within(drawer).getByRole('textbox', { name: 'Name' }), 'Office');
    await user.click(await within(drawer).findByRole('button', { name: /^Create and pay .*429\.00$/ }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`https://business.brmajiyat.com/?business=${created.id}&section=subscription&from=mtb3a&line=mtb3a.solo&interval=year`));
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/profiles')?.body).toMatchObject({ name: 'Office', type: 'BUSINESS', billedSeparately: true });
  });
});

describe('VAT on a business’s prices (MUT-2740)', () => {
  const inIsrael = { ...overview, billingAddress: { country: 'IL', line1: '1 Allenby', city: 'Haifa', postalCode: '3100000' } } as unknown as BillingOverview;
  const IL18 = [{ country: 'IL', percent: 18 }];

  it.each([
    ['off, an Israeli address reads the price alone', { ...inIsrael, vatRates: [] }, 'Another business: ₪39.00 a month'],
    ['on, it reads + VAT', { ...inIsrael, vatRates: IL18 }, 'Another business: ₪39.00 + VAT a month'],
    ['on, but with no address yet, the price alone', { ...overview, vatRates: IL18 }, 'Another business: ₪39.00 a month'],
  ])('another business’s price: %s', async (_, billing, line) => {
    const { user } = portal(`/p/${ORG_A}`, person(true), { 'GET /v1/billing': () => ok(billing as BillingOverview) });
    await openProfileSheet(user);
    await user.click(await screen.findByRole('button', { name: /(New profile|Add business)$/ }));
    const price = await within(await screen.findByRole('dialog', { name: 'New profile' })).findByText(/^Another business: /);
    expect(price.textContent!.replace(/[\u200e\u200f\u2066-\u2069]/g, '')).toBe(line);
  });

  it.each([
    ['off: no VAT anywhere, the total and the charge are the prices', 0],
    ['on: the plan reads + VAT', 702],
  ])('a business’s card %s', async (_, tax) => {
    const bill = { ...studio, line: { ...studio.line!, totalMinor: 3900 + tax } };
    const { user } = portal(`/p/${ORG_A}?billing=true`, person(false), {
      'GET /v1/billing/businesses': () => ok({ items: [bill] }),
      [`POST /v1/billing/businesses/${ORG_A}/packs/documents/preview`]: () => ok({ chargedOn: '2027-01-10', amountMinor: 1900, totalMinor: 1900, currency: 'ILS', next: { on: '2027-02-01', totalMinor: 1900 } }),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    const card = await within(drawer).findByRole('region', { name: 'Rana Studio' });
    expect(card.textContent!.includes('+ VAT')).toBe(tax > 0);
    if (tax > 0) return;
    await user.click(within(card).getByRole('switch', { name: /^Documents/ }));
    expect(await within(card).findByText(/^Charged now: .*19\.00\. Then .*19\.00/)).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/VAT|tax/i);
  });
});

describe('Billing by business (MUT-2630, MUT-2634)', () => {
  it('shows a card per business and sells no plan to the person', async () => {
    portal(`/p/${ORG_A}?billing=true&step=subscribe`, person(false), { 'GET /v1/billing/businesses': () => ok({ items: [studio] }) });
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    const card = await within(drawer).findByRole('region', { name: 'Rana Studio' });
    expect(within(card).getByText(/Renews on/)).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/Staff/);
    expect(within(card).getByRole('link', { name: 'Change plan' })).toHaveAttribute('href', `https://business.brmajiyat.com/?business=${ORG_A}&section=subscription&from=mtb3a`);
    expect(within(drawer).queryByRole('button', { name: /Subscribe|See plans/ })).not.toBeInTheDocument();
  });

  it.each([
    ['on Starter', { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null, paused: false }],
    ['on a grant that ends', { state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: '2099-01-01T00:00:00.000Z', paused: false }],
  ] as const)('someone with no Barmajiyat account %s connects one: no Subscribe, whichever way they came', async (_, billing) => {
    const go = vi.spyOn(identityPage, 'goToIdentityPage').mockImplementation(() => {});
    const mine = { ...person(false), profiles: [personal, { ...free, billing }] } as Me;
    const { user } = portal(`/p/${ORG_A}?billing=true&step=subscribe`, mine, {
      'GET /v1/billing': () => ok({ ...overview, coveredProfileIds: [ORG_A], catalog: { ILS: { month: 3900, year: 42900 }, USD: null }, planRefusal: 'CONNECT_BARMAJIYAT_FIRST' } as unknown as BillingOverview),
      'GET /v1/billing/businesses': () => fail(404, 'NOT_FOUND'),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    await user.click(await within(drawer).findByRole('button', { name: 'Continue with Barmajiyat' }));
    expect(go).toHaveBeenCalledWith({ mode: 'signin', locale: 'en', next: `/p/${ORG_A}`, door: true });
    expect(within(drawer).queryByRole('button', { name: /Subscribe|See plans/ })).not.toBeInTheDocument();
  });

  it('a pack is added after its charge is shown', async () => {
    const on = { ...studio, packs: [{ ...studio.packs[0]!, quantity: 1 }] };
    const { user, api } = portal(`/p/${ORG_A}?billing=true`, person(false), {
      'GET /v1/billing/businesses': () => ok({ items: [studio] }),
      [`POST /v1/billing/businesses/${ORG_A}/packs/documents/preview`]: () => ok({ chargedOn: '2027-01-10', amountMinor: 1900, totalMinor: 2242, currency: 'ILS', next: { on: '2027-02-01', totalMinor: 2242 } }),
      [`PUT /v1/billing/businesses/${ORG_A}/packs/documents`]: () => ok(on),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    await user.click(await within(drawer).findByRole('switch', { name: /^Documents/ }));
    expect(await within(drawer).findByText(/^Charged now: .*22\.42/)).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'PUT')?.body).toEqual({ quantity: 1 }));
  });

  it('MUT-2827: when more is owed than was shown, the new amount is asked about first', async () => {
    const on = { ...studio, packs: [{ ...studio.packs[0]!, quantity: 1 }] };
    let carriedMinor = 0;
    const { user, api } = portal(`/p/${ORG_A}?billing=true`, person(false), {
      'GET /v1/billing/businesses': () => ok({ items: [studio] }),
      [`POST /v1/billing/businesses/${ORG_A}/packs/documents/preview`]: () => ok({ chargedOn: '2027-01-10', amountMinor: 1900, totalMinor: 2242 + carriedMinor, currency: 'ILS', ...(carriedMinor ? { carriedMinor } : {}), next: { on: '2027-02-01', totalMinor: 2242 } }),
      [`PUT /v1/billing/businesses/${ORG_A}/packs/documents`]: () => {
        if (carriedMinor) return ok(on);
        carriedMinor = 39;
        return fail(409, 'CONFLICT', { reason: 'PRICE_CHANGED' });
      },
    });
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    await user.click(await within(drawer).findByRole('switch', { name: /^Documents/ }));
    await user.click(await within(drawer).findByRole('button', { name: 'Add' }));
    expect(await within(drawer).findByText(/^Charged now: .*22\.81/)).toBeInTheDocument();
    expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ quantity: 1 }, { quantity: 1, carriedMinor: 39 }]));
  });

  it('a pack is removed after a confirm, and one already removed says when it ends', async () => {
    const on = { ...studio, packs: [{ ...studio.packs[0]!, quantity: 1 }] };
    const ending = { ...studio, packs: [{ ...studio.packs[0]!, quantity: 1, endsOn: '2027-01-31' }] };
    let bill = on;
    const { user, api } = portal(`/p/${ORG_A}?billing=true`, person(false), {
      'GET /v1/billing/businesses': () => ok({ items: [bill] }),
      [`DELETE /v1/billing/businesses/${ORG_A}/packs/documents`]: () => {
        bill = ending;
        return ok(ending);
      },
    });
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    await user.click(await within(drawer).findByRole('switch', { name: /^Documents/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Remove' }));
    expect(await within(drawer).findByText(/Ends on/)).toBeInTheDocument();
    expect(api.count(`DELETE /v1/billing/businesses/${ORG_A}/packs/documents`)).toBe(1);
  });

  it('with nobody paying for the business, the bill page takes over', async () => {
    const { user } = portal(`/p/${ORG_A}?billing=true`, person(false), {
      'GET /v1/billing/businesses': () => ok({ items: [studio] }),
      [`POST /v1/billing/businesses/${ORG_A}/packs/documents/preview`]: () => fail(409, 'CONFLICT', { reason: 'NO_PAYMENT_METHOD' }),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    await user.click(await within(drawer).findByRole('switch', { name: /^Documents/ }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`https://business.brmajiyat.com/?business=${ORG_A}&section=subscription&from=mtb3a`));
  });
});
