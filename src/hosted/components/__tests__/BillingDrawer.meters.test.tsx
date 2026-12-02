import { beforeEach, describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { ORG_B, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import type { BillingEntitlement, BillingOverview } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-754 (plan MUT-751, wireframe mut-733 "meters", variant A): Billing's usage rows on Starter, on a paid plan and on
 * the Pilot panel are one component. Each row is the paid-plan look: its name, "N of cap", a thin bar, butter from the
 * plan's own start (Starter 80%, others 90%). Paid plans also show the businesses line. The test ids stay.
 */

type Level = 'ok' | 'near' | 'nudge' | 'at_cap';
const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const STARTER: BillingEntitlement = { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null } as BillingEntitlement;
const PAID: BillingEntitlement = { state: 'ACTIVE', source: 'STRIPE', tier: 'BUSINESS', until: null };
const PILOT: BillingEntitlement = { state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: iso(50) };

const usage = (plan: 'starter' | 'business', documents: [number, number, Level], scans: [number, number, Level], businesses: { used: number; limit: number | null }, partners: number | null) => ({
  month: '2026-12',
  resetsOn: '2027-01-01',
  plan,
  meters: [
    { meter: 'documents' as const, used: documents[0], limit: documents[1], level: documents[2] },
    { meter: 'scans' as const, used: scans[0], limit: scans[1], level: scans[2] },
  ],
  businesses,
  partners: { limit: partners },
});

const overview = (over: Partial<BillingOverview>): BillingOverview =>
  ({
    configured: true,
    subscription: null,
    canManage: false,
    trial: null,
    catalog: { ILS: null, USD: null },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: [] },
    coveredProfileIds: [ORG_B],
    offer: null,
    yearlySwitch: null,
    starter: { chosenAt: null, canContinueFree: false },
    ...over,
  }) as BillingOverview;

function portal(billing: BillingOverview, entitlement: BillingEntitlement, locale: 'en' | 'ar' = 'en') {
  const profiles = [profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing: entitlement })];
  stubApi({ 'GET /v1/me': () => ok(me(profiles, locale)), 'GET /v1/billing': () => ok(billing), ...emptyProfileRoutes() });
  return renderPortal(`/p/${ORG_B}?billing=true`);
}

const starterBilling = (documents: [number, Level], scans: [number, Level]) =>
  overview({ currentPlan: 'starter', usage: usage('starter', [documents[0], 3, documents[1]], [scans[0], 12, scans[1]], { used: 1, limit: 1 }, 0) });
const paidBilling = (documents: number, level: Level) =>
  overview({ currentPlan: 'business', catalog: { ILS: { month: 8900, year: 89000 }, USD: null }, usage: usage('business', [documents, 250, level], [41, 500, 'ok'], { used: 2, limit: 3 }, 2) });
const PILOT_PLANS = [{ plan: 'business' as const, expectedMonthly: { ILS: 8900, USD: 2700 }, limits: { businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500 } }];
const pilotBilling = (documents: number) =>
  overview({
    currentPlan: 'business',
    pilot: { cohort: 'dec-2026', startedAt: iso(-10), endsAt: iso(50), welcomeSeenAt: iso(-9), firstScanAt: null, firstInvoiceAt: null, pricesExpected: true, plans: PILOT_PLANS },
    usage: usage('business', [documents, 250, 'ok'], [31, 500, 'ok'], { used: 1, limit: 3 }, 2),
  });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});

describe('Billing usage rows are one component (MUT-754)', () => {
  it('Starter: the paid-plan look, a name and "N of cap", with its own 80% start and the "left" line under the row', async () => {
    portal(starterBilling([1, 'near'], [7, 'ok']), STARTER);
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    const documents = await within(drawer).findByTestId('usage-documents');
    expect(documents).toHaveClass('hp-meter-row');
    expect(within(documents).getByText('Documents this month')).toBeInTheDocument();
    expect(within(documents).getByText('1 of 3')).toBeInTheDocument();
    expect(within(documents).getByRole('progressbar', { name: 'Documents this month, 1 of 3' })).toHaveAttribute('aria-valuenow', '1');
    expect(documents).toHaveAttribute('data-tone', 'butter');
    expect(within(documents).getByText('2 documents left this month')).toBeInTheDocument();
    const scans = within(drawer).getByTestId('usage-scans');
    expect(scans).toHaveClass('hp-meter-row');
    expect(scans).not.toHaveAttribute('data-tone');
    expect(within(scans).getByText('7 of 12')).toBeInTheDocument();
  });

  it('a paid plan: documents, scans and now the businesses line; butter from 90% with Upgrade under that row only', async () => {
    portal(paidBilling(230, 'nudge'), PAID);
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    const documents = await within(drawer).findByTestId('meter-documents');
    expect(documents).toHaveAttribute('data-tone', 'butter');
    expect(within(documents).getByRole('button', { name: 'Upgrade to Firm' })).toBeInTheDocument();
    expect(within(drawer).getByTestId('meter-scans')).toHaveTextContent('41 of 500');
    const businesses = within(drawer).getByTestId('meter-businesses');
    expect(businesses).toHaveClass('hp-meter-row');
    expect(within(businesses).getByText('Businesses')).toBeInTheDocument();
    expect(within(businesses).getByText('2 of 3')).toBeInTheDocument();
    expect(businesses).not.toHaveAttribute('data-tone');
    expect(within(businesses).queryByRole('button', { name: /^Upgrade/ })).toBeNull();
    expect(within(drawer).getByText('2 partners per business')).toBeInTheDocument();
  });

  it('a paid plan whose businesses are at 90% turns that row butter and names no Upgrade (a business is never refused here)', async () => {
    const billing = paidBilling(1, 'ok');
    billing.usage = usage('business', [1, 250, 'ok'], [1, 500, 'ok'], { used: 3, limit: 3 }, 2) as BillingOverview['usage'];
    portal(billing, PAID);
    const businesses = await screen.findByTestId('meter-businesses');
    expect(businesses).toHaveAttribute('data-tone', 'butter');
  });

  it('the Pilot panel: the same row for documents, scans and businesses, butter from 90%, no Upgrade and no status', async () => {
    portal(pilotBilling(225), PILOT);
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    const documents = await within(drawer).findByTestId('usage-line-documents');
    expect(documents).toHaveClass('hp-meter-row');
    expect(documents).toHaveAttribute('data-tone', 'butter');
    expect(within(documents).getByText('225 of 250')).toBeInTheDocument();
    expect(within(documents).queryByRole('button', { name: /^Upgrade/ })).toBeNull();
    const scans = within(drawer).getByTestId('usage-line-scans');
    expect(scans).toHaveClass('hp-meter-row');
    expect(scans).not.toHaveAttribute('data-tone');
    const businesses = within(drawer).getByTestId('usage-line-businesses');
    expect(businesses).toHaveClass('hp-meter-row');
    expect(within(businesses).getByText('1 of 3')).toBeInTheDocument();
  });

  it('reads in Arabic with the count kept left to right', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(paidBilling(230, 'nudge'), PAID, 'ar');
    const businesses = await screen.findByTestId('meter-businesses');
    expect(within(businesses).getByText('2 من 3')).toBeInTheDocument();
    expect(businesses.querySelector('bdi')).not.toBeNull();
  });
});
