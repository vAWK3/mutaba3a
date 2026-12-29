import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, me, ok, openProfileSheet, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { BillingOverview, BusinessBill, Me } from '../../api/client';
import { billNavigation } from '../../pages/profile/billPage';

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
  staffLimit: 3,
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

describe('Billing by business (MUT-2630, MUT-2634)', () => {
  it('shows a card per business and sells no plan to the person', async () => {
    portal(`/p/${ORG_A}?billing=true&step=subscribe`, person(false), { 'GET /v1/billing/businesses': () => ok({ items: [studio] }) });
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    const card = await within(drawer).findByRole('region', { name: 'Rana Studio' });
    expect(within(card).getByText(/Renews on/)).toBeInTheDocument();
    expect(within(card).getByText('Staff: up to 3')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Change plan' })).toHaveAttribute('href', `https://business.brmajiyat.com/?business=${ORG_A}&section=subscription&from=mtb3a`);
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
