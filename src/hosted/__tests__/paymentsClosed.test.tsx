import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { BillingEntitlement, BillingOverview, BusinessBill, Me } from '../api/client';
import { billingViewOf, isSellable, paymentsClosedOf } from '../data/billingView';
import { PORTAL_LANGUAGE_KEY } from '../i18n/HostedLanguageProvider';
import { ORG_A, ORG_B, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from './harness';

/**
 * ADR-811 (PAYMENTS_OPEN): GET /v1/billing says `paymentsOpen: false`. No button leads to a plan or a card, whatever
 * address asks for one; what someone has can still be ended. A server older than the field reads as open.
 */
const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const PRICES = { ILS: { month: 3900, year: 39000 }, USD: { month: 1000, year: 10000 } };
const NO_PRICES = { ILS: null, USD: null };

const overview = (over: Record<string, unknown> = {}): BillingOverview =>
  ({
    configured: true, paymentsOpen: false, subscription: null, canManage: false, trial: null, catalog: NO_PRICES,
    countries: { consumer: [], consumerEverywhere: true, customTaxId: [] }, coveredProfileIds: [ORG_B], offer: null, yearlySwitch: null, plans: [], ...over,
  }) as unknown as BillingOverview;

const ent = (state: BillingEntitlement['state'], source: BillingEntitlement['source']): BillingEntitlement => ({ state, source, tier: null, until: null }) as BillingEntitlement;
const personal = (billing: BillingEntitlement) => profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing });

function portal(path: string, mine: Me, billing: BillingOverview, routes: Record<string, Handler> = {}) {
  const api = stubApi({ 'GET /v1/me': () => ok(mine), 'GET /v1/billing': () => ok(billing), ...emptyProfileRoutes(), ...routes });
  return { ...renderPortal(path), api };
}

const SELLING = /subscribe|see plans|choose a plan|upgrade|resume now|change plan/i;
const noSelling = (root: HTMLElement) => {
  for (const role of ['button', 'link'] as const) expect(within(root).queryAllByRole(role, { name: SELLING })).toEqual([]);
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the rule', () => {
  it('only false closes; a missing field is a server from before the setting', () => {
    expect(paymentsClosedOf(overview())).toBe(true);
    expect(paymentsClosedOf(overview({ paymentsOpen: true }))).toBe(false);
    expect(paymentsClosedOf(overview({ paymentsOpen: undefined }))).toBe(false);
    expect(paymentsClosedOf(undefined)).toBe(false);
  });

  it('closed, nothing sells even if a price arrives', () => {
    expect(isSellable(overview({ catalog: PRICES }))).toBe(false);
    expect(isSellable(overview({ catalog: PRICES, paymentsOpen: true }))).toBe(true);
  });

  it('a failed card opens Stripe’s page as a whole, not its card form', () => {
    const subscription = { tier: 'FREELANCER', status: 'past_due', interval: 'month', currency: 'ILS', currentPeriodEnd: iso(20), cancelAtPeriodEnd: false };
    const view = (paymentsOpen: boolean) => billingViewOf(overview({ subscription, canManage: true, paymentsOpen }), [], new Date());
    expect(['updateCard', 'payInPortal']).toContain(view(true).action);
    expect(view(false).action).toBe('manage');
  });
});

describe('Billing', () => {
  it.each(['subscribe', 'change', 'switch'])('asked for step=%s, shows where the person stands and no way to buy', async (step) => {
    portal(`/p/${ORG_B}?billing=true&step=${step}`, me([personal(ent('ACTIVE', 'STARTER'))], 'en'), overview({ currentPlan: 'starter' }));
    const drawer = await screen.findByRole('dialog');
    await waitFor(() => expect(within(drawer).queryByRole('status', { name: /loading/i })).toBeNull());
    noSelling(drawer);
  });

  it('a pack that is on can be taken off, not added to; one that is off can’t be switched on', async () => {
    const bill: BusinessBill = {
      profileId: ORG_A, name: 'Rana Studio', plan: 'solo', readOnly: false, billPage: true,
      line: { interval: 'month', amountMinor: 3900, totalMinor: 3900, currency: 'ILS', renewsOn: '2027-02-01' }, meters: [], staffLimit: null,
      packs: [
        { pack: 'documents', quantity: 1, priceMinor: 1900, currency: 'ILS', interval: 'month', many: true },
        { pack: 'scans', quantity: 0, priceMinor: 1900, currency: 'ILS', interval: 'month', many: false },
      ],
    } as unknown as BusinessBill;
    const studio = profile({ id: ORG_A, name: 'Rana Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });
    const mine = me([personal(ent('ACTIVE', 'STARTER')), studio], 'en');
    portal(`/p/${ORG_A}?billing=true`, mine, overview({ currentPlan: 'starter' }), { 'GET /v1/billing/businesses': () => ok({ items: [bill] }) });
    const switches = await screen.findAllByRole('switch');
    const on = switches.find((s) => s.getAttribute('aria-checked') === 'true')!;
    const off = switches.find((s) => s.getAttribute('aria-checked') === 'false')!;
    expect(on).not.toHaveAttribute('aria-disabled');
    expect(off).toHaveAttribute('aria-disabled', 'true');
    noSelling(screen.getByRole('dialog'));
  });
});

describe('a profile whose plan ended', () => {
  it('says it is read-only and gives the records, without asking for a subscription', async () => {
    const mine = { ...me([personal(ent('READ_ONLY', 'STRIPE'))], 'en'), billingStanding: 'read-only' } as Me;
    portal(`/p/${ORG_B}`, mine, overview());
    const banner = await screen.findByRole('region', { name: 'Your plan' });
    expect(within(banner).getByText('This profile is read-only')).toBeInTheDocument();
    await waitFor(() => expect(within(banner).queryByText(/subscribe/i)).toBeNull());
    expect(within(banner).getByRole('button', { name: 'Download my records' })).toBeInTheDocument();
    await waitFor(() => noSelling(banner));
  });
});
