import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import type { BillingEntitlement, BillingOverview, Me } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

const trackPortal = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));
const sent = (event: string) => trackPortal.mock.calls.filter((c: unknown[]) => c[0] === event).map((c: unknown[]) => c[1]);

/**
 * MUT-1724 (ADR-512 §13.2–13.3): Billing shows the Accountant plan's line ("Accountant · ₪0.00") while it covers, and
 * offers it to an approved accountant who has none (place `billing`); nobody else sees either.
 */

const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();

type AccountantPlanState = 'NONE' | 'ACTIVE' | 'GRACE' | 'LAPSED';
const accountantPlan = (state: AccountantPlanState) => ({
  state,
  source: state === 'NONE' ? null : 'STRIPE',
  until: state === 'NONE' ? null : iso(20),
  cancelAtPeriodEnd: false,
  interval: state === 'NONE' ? null : 'month',
  currency: state === 'NONE' ? null : 'ILS',
  catalog: { ILS: { month: 0 }, USD: { month: 0 } },
});

const overview = (over: Record<string, unknown> = {}): BillingOverview =>
  ({
    configured: true,
    subscription: null,
    canManage: true,
    trial: null,
    catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL', 'JO'] },
    coveredProfileIds: [ORG_B, ORG_A],
    offer: null,
    yearlySwitch: null,
    currentPlan: 'accountant',
    billingAddress: null,
    accountantPlan: null,
    ...over,
  }) as unknown as BillingOverview;

const STARTER = { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null } as BillingEntitlement;
const ACCOUNTANT = { state: 'ACTIVE', source: 'STRIPE', tier: 'ACCOUNTANT', until: iso(20) } as unknown as BillingEntitlement;

function portal(billing: BillingOverview, accountant: boolean, search = '') {
  const base = me(
    [
      profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing: STARTER }),
      profile({ id: ORG_A, name: 'Hadi Accounting', owned: true, type: 'BUSINESS', writerOfRecord: null, billing: accountant ? ACCOUNTANT : STARTER }),
    ],
    'en',
  );
  const body = { ...base, user: { ...base.user, roles: { business: false, accountant: true } }, billingStanding: 'open' } as Me;
  stubApi({ 'GET /v1/me': () => ok(body), 'GET /v1/billing': () => ok(billing), ...emptyProfileRoutes() });
  return renderPortal(`/p/${ORG_A}?billing=true${search}`);
}

beforeEach(() => {
  trackPortal.mockClear();
  sessionStorage.clear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});

describe('MUT-1724: the Accountant plan in Billing', () => {
  it('covering: the line reads "Accountant · ₪0.00" and no offer shows', async () => {
    portal(overview({ accountantPlan: accountantPlan('ACTIVE') }), true);
    expect(await screen.findByTestId('accountant-plan-line')).toHaveTextContent(/Accountant · ₪\s?0\.00/);
    expect(screen.queryByRole('button', { name: 'Subscribe' })).toBeNull();
  });

  it('GRACE still shows the line', async () => {
    portal(overview({ accountantPlan: accountantPlan('GRACE') }), true);
    expect(await screen.findByTestId('accountant-plan-line')).toBeInTheDocument();
  });

  it('an approved accountant with no plan is offered it (country, then Subscribe), and no line shows', async () => {
    portal(overview({ currentPlan: 'starter', accountantPlan: accountantPlan('NONE') }), false);
    expect(await screen.findByTestId('accountant-plan-offer')).toBeInTheDocument();
    expect(screen.getByLabelText('Country')).toBeInTheDocument();
    expect(screen.queryByTestId('accountant-plan-line')).toBeNull();
  });

  it('without accountant access (no `accountantPlan`), neither shows', async () => {
    portal(overview({ currentPlan: 'starter' }), false);
    await screen.findByRole('heading', { level: 3 });
    await waitFor(() => expect(screen.queryByTestId('accountant-plan-offer')).toBeNull());
    expect(screen.queryByTestId('accountant-plan-line')).toBeNull();
  });
});

describe('MUT-1724: back from the Accountant Checkout', () => {
  it('waits for the Accountant plan, not a profile subscription, then counts accountant_plan_subscribed once', async () => {
    sessionStorage.setItem('mtb3a.accountantCheckout', JSON.stringify({ place: 'billing', currency: 'ILS' }));
    portal(overview({ accountantPlan: accountantPlan('ACTIVE') }), true, '&checkout=success');
    await waitFor(() => expect(sent('accountant_plan_subscribed')).toEqual([{ place: 'billing', currency: 'ILS' }]));
    expect(sessionStorage.getItem('mtb3a.accountantCheckout')).toBeNull();
  });

  it('a profile plan\'s return counts nothing', async () => {
    portal(overview({ accountantPlan: accountantPlan('ACTIVE') }), true, '&checkout=success');
    // Without the Accountant memory the drawer waits on a profile subscription, which never comes here.
    await waitFor(() => expect(screen.queryAllByRole('dialog').length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent('accountant_plan_subscribed')).toEqual([]);
  });
});

