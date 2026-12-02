import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-761 (epic MUT-751, amends ADR-330): the Pilot panel's prices when plans are on sale. GET /v1/billing is answered
 * as a pilot tester's with `pricesExpected` false and the catalog's monthly prices (Business ₪99, a price the shipped
 * Expected file doesn't have), so the panel can only show what the server sent.
 */

const seed = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1 });

function pilotBilling() {
  const plan = (name: string, ils: number, usd: number, limits: [number, number, number, number]) => ({
    plan: name,
    expectedMonthly: { ILS: ils, USD: usd },
    limits: { businesses: limits[0], partners: limits[1], documentsPerMonth: limits[2], scansPerMonth: limits[3] },
  });
  return {
    configured: true,
    subscription: null,
    canManage: false,
    trial: null,
    catalog: { ILS: null, USD: null },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: [] },
    coveredProfileIds: [OFFICE_A],
    offer: null,
    yearlySwitch: null,
    starter: null,
    usage: {
      month: '2026-12',
      resetsOn: '2027-01-01',
      plan: 'business',
      meters: [
        { meter: 'documents', used: 12, limit: 250, level: 'ok' },
        { meter: 'scans', used: 31, limit: 500, level: 'ok' },
      ],
      businesses: { used: 1, limit: 3 },
      partners: { limit: 2 },
    },
    pilot: {
      cohort: 'dec-2026',
      startedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 50 * 86_400_000).toISOString(),
      welcomeSeenAt: new Date().toISOString(),
      firstScanAt: null,
      firstInvoiceAt: null,
      watchConsentAt: null,
      pricesExpected: false,
      plans: [plan('solo', 3900, 1200, [1, 0, 50, 100]), plan('business', 9900, 2900, [3, 2, 250, 500]), plan('firm', 24900, 7500, [6, 2, 1000, 2000])],
    },
    pilotEnded: null,
  };
}

async function openBilling(page: Page, language: 'en' | 'ar') {
  await page.route('**/v1/billing', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pilotBilling()) }));
  await seed().open(page, `/p/${OFFICE_A}/payments?billing=true`, language);
  const dialog = page.getByRole('dialog', { name: language === 'ar' ? 'الاشتراك' : 'Billing' });
  const plans = dialog.getByTestId('pilot-plans');
  await expect(plans).toBeVisible();
  return plans;
}

test('With plans on sale, the Pilot panel shows each plan’s price with "a month + VAT where it applies" and no Expected', { tag: '@portal.pilot.pilot-final-prices' }, async ({ page, step }) => {
  await step('A pilot tester, with Solo, Business and Firm on sale, opens You › Account › Billing', async () => {
    const plans = await openBilling(page, 'en');
    await expect(plans.getByTestId('pilot-plan-solo').locator('.hp-pilot-plan-price')).toHaveText('₪39.00 a month + VAT where it applies');
    await expect(plans.getByTestId('pilot-plan-business').locator('.hp-pilot-plan-price')).toHaveText('₪99.00 a month + VAT where it applies');
    await expect(plans.getByTestId('pilot-plan-firm').locator('.hp-pilot-plan-price')).toHaveText('₪249.00 a month + VAT where it applies');
    await expect(plans.getByText('Expected')).toHaveCount(0);
  });

  await step('Open it at 375 px in Arabic', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    const plans = await openBilling(page, 'ar');
    await expect(plans.locator('.hp-pilot-plan-price')).toHaveCount(3);
    for (const price of await plans.locator('.hp-pilot-plan-price').all()) await expect(price).toContainText('شهريًا + الضريبة حيث تنطبق');
    await expect(plans.getByText('متوقّع')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'pilot final prices, ar 375');
  });
});
