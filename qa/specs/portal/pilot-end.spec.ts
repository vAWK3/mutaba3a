import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, QA_USER_ID, office, type StubProfile } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-1106 (epic MUT-1101, layout A, PILOT_END on): a pilot's last month through the portal. GET /v1/billing is answered
 * as a tester's, with the stage, the recap and the plans' pilot offer the server sends; dates are relative to now so the
 * run never ages out. Stripe is not in this app: the Subscribe step opens and is judged, Continue is not pressed
 * (the server's checkout and offer are route-tested; the funnel events are unit-tested).
 */

const DAY = 86_400_000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const PLAN_NAMES = ['solo', 'business', 'firm'] as const;
const plans = () =>
  PLAN_NAMES.map((plan, i) => ({
    plan,
    catalog: { ILS: { month: [3900, 8900, 24900][i], year: [39000, 89000, 249000][i] }, USD: { month: 1200, year: 12000 } },
    limits: { businesses: [1, 3, 6][i], partners: [0, 2, 2][i], documentsPerMonth: [50, 250, 1000][i], scansPerMonth: [100, 500, 2000][i] },
    launch: { id: 'pilot-plans-2026', firstYear: { ILS: [19500, 44500, 124500][i], USD: 6000 } },
    pilotOffer: { id: 'pilot-plans-2026', percentOff: 50, endsAt: iso(5) },
  }));

const RECAP = { from: iso(-40), to: iso(0), transactions: 137, allocationNumbers: 41, minutesSaved: 400, rows: [], starterDrops: [] };

interface Shape {
  pilot?: { stage: string; endsAt: string } | null;
  ended?: { endedAt: string; graceEndsAt: string; stage: string; droppedSeenAt?: string | null } | null;
  subscription?: Record<string, unknown> | null;
  shared?: { stage: string; endsAt: string };
  recap?: typeof RECAP & { starterDrops: Array<{ key: string; used: number; starterCap: number }> };
  currentPlan?: string;
}

function billing(shape: Shape) {
  return {
    configured: true,
    subscription: shape.subscription ?? null,
    canManage: false,
    trial: null,
    catalog: { ILS: { month: 8900, year: 89000 }, USD: null },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL'] },
    coveredProfileIds: [OFFICE_A],
    offer: { id: 'pilot-plans-2026', percentOff: 50, endsAt: iso(5), interval: 'year', eligible: true, firstYear: { ILS: 19500, USD: 6000 } },
    yearlySwitch: null,
    starter: { chosenAt: null, canContinueFree: false },
    currentPlan: shape.currentPlan ?? 'business',
    plans: plans(),
    billingAddress: { country: 'IL', line1: '1 Main', city: 'Haifa', postalCode: '12345' },
    pilot: shape.pilot
      ? { cohort: 'dec-2026', startedAt: iso(-40), endsAt: shape.pilot.endsAt, welcomeSeenAt: iso(-39), firstScanAt: null, firstInvoiceAt: null, watchConsentAt: null, pricesExpected: false, plans: [], stage: shape.pilot.stage }
      : null,
    pilotEnded: shape.ended ? { cohort: 'dec-2026', ...shape.ended } : null,
    pilotRecap: shape.shared ? null : (shape.recap ?? RECAP),
    ...(shape.shared ? { sharedPilotRecap: { ...RECAP, cohort: 'dec-2026', ...shape.shared } } : {}),
  };
}

const own = (until: string | null): StubProfile => ({ ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until } });
const seed = (shape: Shape, profile: StubProfile, moments = false) => new FakeApi({ profiles: [profile], clients: 1, billing: billing(shape), moments });

test('The Home line counts down: calm from 30 days, butter from 7, and no Hide in the last 3', { tag: '@portal.pilot.pilot-end-banner' }, async ({ page, step }) => {
  await step('A tester with a pilot ending in 25 days opens MTB3A', async () => {
    await seed({ pilot: { stage: 'd30', endsAt: iso(25) } }, own(iso(25))).open(page, `/p/${OFFICE_A}`, 'en');
    const line = page.getByTestId('pilot-end-line');
    await expect(line).toContainText(/^Pilot · ends /);
    await expect(line).not.toHaveAttribute('data-tone', 'butter');
    await expect(line.getByRole('button', { name: 'Choose a plan' })).toBeVisible();
  });

  await step('Press Hide for 3 days', async () => {
    await page.getByRole('button', { name: 'Hide for 3 days' }).click();
    await expect(page.getByTestId('pilot-end-line')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('pilot-end-line')).toHaveCount(0);
  });

  await step('With 5 days left the line is back in butter, counting the days', async () => {
    // The 3-day hide pressed 20 days ago has run out: this device's remembered hide is gone.
    await page.evaluate(() => localStorage.removeItem('mutaba3a-pilot-line-hidden'));
    await seed({ pilot: { stage: 'd7', endsAt: iso(5) } }, own(iso(5))).open(page, `/p/${OFFICE_A}`, 'en', { chooseLanguage: false });
    const line = page.getByTestId('pilot-end-line');
    await expect(line).toContainText(/^5 days left · ends /);
    await expect(line).toHaveAttribute('data-tone', 'butter');
  });

  await step('With 1 day left it says tomorrow and cannot be hidden', async () => {
    await seed({ pilot: { stage: 'd1', endsAt: iso(0.6) } }, own(iso(0.6))).open(page, `/p/${OFFICE_A}`, 'en', { chooseLanguage: false });
    const line = page.getByTestId('pilot-end-line');
    await expect(line).toContainText('Pilot ends tomorrow');
    await expect(line.getByRole('button', { name: 'Hide for 3 days' })).toHaveCount(0);
  });

  await step('In Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await seed({ pilot: { stage: 'd30', endsAt: iso(25) } }, own(iso(25))).open(page, `/p/${OFFICE_A}`, 'ar');
    await expect(page.getByTestId('pilot-end-line')).toContainText(/^التجربة المبكرة · تنتهي /);
    await expect(page.getByTestId('pilot-end-line').getByRole('button', { name: 'اختيار البرنامج' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'the pilot line in Arabic at 375 px');
  });
});

test('The Pilot panel carries the recap with the server’s numbers', { tag: '@portal.pilot.pilot-recap' }, async ({ page, step }) => {
  await step('Open You › Account › Billing during the pilot', async () => {
    await seed({ pilot: { stage: 'd14', endsAt: iso(12) } }, own(iso(12))).open(page, `/p/${OFFICE_A}?billing=true`, 'en');
    const recap = page.getByRole('dialog', { name: 'Billing' }).getByTestId('pilot-recap');
    await expect(recap.getByRole('heading', { name: 'Your pilot' })).toBeVisible();
    await expect(recap.getByTestId('pilot-recap-transactions')).toHaveText('137 transactions recorded');
    await expect(recap.getByTestId('pilot-recap-allocations')).toHaveText('41 allocation numbers');
    await expect(recap.getByTestId('pilot-recap-time')).toHaveText('about 6 hours saved');
    await expect(recap.getByTestId('pilot-recap-drops')).toHaveCount(0);
  });

  await step('On Starter after the grace the recap lists only what was used beyond Starter', async () => {
    const recap = { ...RECAP, starterDrops: [{ key: 'allocation_api', used: 4, starterCap: 0 }, { key: 'documents', used: 40, starterCap: 3 }] };
    const starter: StubProfile = { ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'ACTIVE', source: 'NONE', tier: null, until: null } };
    await seed({ currentPlan: 'starter', ended: { endedAt: iso(-9), graceEndsAt: iso(-2), stage: 'grace_over' }, recap }, starter).open(page, `/p/${OFFICE_A}?billing=true`, 'en', { chooseLanguage: false });
    const card = page.getByRole('dialog', { name: 'Billing' }).getByTestId('pilot-recap');
    await expect(card.getByTestId('pilot-recap-drops')).toContainText('Allocation numbers by hand');
    await expect(card.getByTestId('pilot-recap-drops')).toContainText('40 documents a month → 3');
    await expect(card.getByText('Nothing is deleted.')).toBeVisible();
  });

  await step('In Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await seed({ pilot: { stage: 'd14', endsAt: iso(12) } }, own(iso(12))).open(page, `/p/${OFFICE_A}?billing=true`, 'ar');
    const card = page.getByRole('dialog').getByTestId('pilot-recap');
    await expect(card.getByRole('heading', { name: 'تجربتك المبكرة' })).toBeVisible();
    await expect(card.getByTestId('pilot-recap-transactions')).toContainText('137 حركة مسجّلة');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'the recap in Arabic at 375 px');
  });
});

test('Choose a plan opens the plan they were granted, yearly, with their own offer', { tag: '@portal.pilot.pilot-checkout-entry' }, async ({ page, step }) => {
  await step('A tester with 5 days left presses Choose a plan on the Home line', async () => {
    await seed({ pilot: { stage: 'd7', endsAt: iso(5) } }, own(iso(5))).open(page, `/p/${OFFICE_A}`, 'en');
    await page.getByTestId('pilot-end-line').getByRole('button', { name: 'Choose a plan' }).click();
    const subscribe = page.getByRole('dialog', { name: 'Subscribe' });
    await expect(subscribe.getByRole('radio', { name: /^Business/ })).toBeChecked();
    await expect(subscribe.getByText(/First year ₪445\.00/)).toBeVisible();
    await expect(subscribe.getByText(/₪445\.00 for the first year instead of ₪890\.00/)).toBeVisible();
  });

  await step('The same from a mail link, at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await seed({ pilot: { stage: 'd7', endsAt: iso(5) } }, own(iso(5))).open(page, `/p/${OFFICE_A}?billing=true&pilot_mail=d7&step=subscribe`, 'en', { chooseLanguage: false });
    const subscribe = page.getByRole('dialog', { name: 'Subscribe' });
    await expect(subscribe.getByRole('radio', { name: /^Business/ })).toBeChecked();
    await expect(subscribe.getByRole('button', { name: 'Continue to payment' })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'the checkout step from a mail at 375 px');
  });
});

test('A co-owner sees the date and who manages the plan, with no pay button', { tag: '@portal.pilot.pilot-co-owner' }, async ({ page, step }) => {
  const shared: StubProfile = {
    ...office(OFFICE_A, 'Sima Laundry'),
    owners: [
      { userId: 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0', name: 'Sima Khoury', email: 'sima@laundry.ps', creator: true },
      { userId: QA_USER_ID, name: 'Rami Khoury', email: 'rami@laundry.ps', creator: false },
    ],
    billing: { state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: iso(12) },
  };
  const coOwner = () => seed({ currentPlan: 'business' }, shared);

  await step('The co-owner opens MTB3A during the creator’s pilot', async () => {
    const api = coOwner();
    // No pilot for the co-owner themselves: the billing read has neither `pilot` nor `pilotEnded`.
    await api.open(page, `/p/${OFFICE_A}`, 'en');
    const line = page.getByTestId('pilot-end-line');
    await expect(line).toContainText(/Pilot · ends .* · Managed by Sima Khoury/);
    await expect(line.getByRole('button', { name: 'Choose a plan' })).toHaveCount(0);
  });

  await step('View the plan opens Billing with the manager and no plan action', async () => {
    await page.getByRole('button', { name: 'View the plan' }).click();
    const dialog = page.getByRole('dialog', { name: 'Billing' });
    await expect(dialog.getByTestId('pilot-managed-by')).toHaveText('Managed by Sima Khoury');
    await expect(dialog.getByRole('button', { name: /Choose a plan|Subscribe/ })).toHaveCount(0);
  });
});

test('After the end, Pilot ended · Starter on <date> stays until the grace is over', { tag: '@portal.pilot.pilot-grace' }, async ({ page, step }) => {
  const ended = { endedAt: iso(-2), graceEndsAt: iso(5), stage: 'grace' };

  await step('A tester two days after the end opens MTB3A', async () => {
    await seed({ ended }, own(iso(5))).open(page, `/p/${OFFICE_A}`, 'en');
    const line = page.getByTestId('pilot-end-line');
    await expect(line).toContainText(/^Pilot ended · Starter on /);
    await expect(line.getByRole('button', { name: 'Hide for 3 days' })).toHaveCount(0);
    await expect(line).toHaveAttribute('data-tone', 'butter');
  });

  await step('Billing says the same, with the recap and Choose a plan', async () => {
    await page.getByRole('button', { name: 'Choose a plan' }).first().click();
    const subscribe = page.getByRole('dialog', { name: 'Subscribe' });
    await expect(subscribe.getByRole('radio', { name: /^Business/ })).toBeChecked();
    await seed({ ended }, own(iso(5))).open(page, `/p/${OFFICE_A}?billing=true`, 'en', { chooseLanguage: false });
    const dialog = page.getByRole('dialog', { name: 'Billing' });
    await expect(dialog.getByRole('heading', { name: /^Pilot ended · Starter on / })).toBeVisible();
    await expect(dialog.getByTestId('pilot-recap')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Choose a plan' })).toBeVisible();
  });

  await step('In Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await seed({ ended }, own(iso(5))).open(page, `/p/${OFFICE_A}`, 'ar');
    await expect(page.getByTestId('pilot-end-line')).toContainText(/^انتهت التجربة المبكرة · البداية من /);
    await expectNoHorizontalOverflow(page, 'the grace line in Arabic at 375 px');
  });
});

test('Seven days before the end the recap opens once as a sheet', { tag: '@portal.pilot.recap-moment' }, async ({ page, step }) => {
  const sheetApi = (days = 6) => seed({ pilot: { stage: 'd7', endsAt: iso(days) } }, own(iso(days)), true);

  await step('A tester with 6 days left opens MTB3A', async () => {
    await sheetApi().open(page, `/p/${OFFICE_A}`, 'en');
    const sheet = page.getByTestId('pilot-recap-sheet');
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText(/6 days left · ends /);
    await expect(sheet.getByTestId('pilot-recap-sheet-transactions')).toContainText('137 transactions recorded');
    await expect(sheet.getByTestId('pilot-recap-sheet-allocations')).toContainText('41 allocation numbers');
    await expect(sheet.getByTestId('pilot-recap-sheet-time')).toContainText('about 6 hours saved');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Choose a plan' })).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Later' })).toBeVisible();
  });

  await step('Press Later, then reload', async () => {
    await page.getByRole('button', { name: 'Later' }).click();
    await expect(page.getByTestId('pilot-recap-sheet')).toHaveCount(0);
    // The FakeApi keeps the ledger across the reload as the server's does: once answered, the sheet does not come back.
    await page.evaluate(() => sessionStorage.clear());
  });

  await step('A tester presses Choose a plan on the sheet', async () => {
    await sheetApi().open(page, `/p/${OFFICE_A}`, 'en', { chooseLanguage: false });
    await page.getByRole('dialog').getByRole('button', { name: 'Choose a plan' }).click();
    const subscribe = page.getByRole('dialog', { name: 'Subscribe' });
    await expect(subscribe.getByRole('radio', { name: /^Business/ })).toBeChecked();
  });

  await step('The co-owner of the creator’s Business profile opens MTB3A with 5 days left', async () => {
    const shared: StubProfile = {
      ...office(OFFICE_A, 'Sima Laundry'),
      owners: [
        { userId: 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0', name: 'Sima Khoury', email: 'sima@laundry.ps', creator: true },
        { userId: QA_USER_ID, name: 'Rami Khoury', email: 'rami@laundry.ps', creator: false },
      ],
      billing: { state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: iso(5) },
    };
    await page.evaluate(() => sessionStorage.clear());
    await seed({ shared: { stage: 'd7', endsAt: iso(5) } }, shared, true).open(page, `/p/${OFFICE_A}`, 'en', { chooseLanguage: false });
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Managed by Sima Khoury')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Choose a plan' })).toHaveCount(0);
  });

  await step('In Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => sessionStorage.clear());
    await sheetApi().open(page, `/p/${OFFICE_A}`, 'ar');
    await expect(page.getByRole('dialog')).toContainText(/بقيت 6 أيام · تنتهي /);
    await expect(page.getByTestId('pilot-recap-sheet-transactions')).toContainText('حركة مسجّلة');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'the recap sheet in Arabic at 375 px');
  });
});

const STARTER_DROPS = [
  { key: 'allocation_api', used: 4, starterCap: 0 },
  { key: 'documents', used: 40, starterCap: 3 },
];
const starterOwn = (): StubProfile => ({ ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null } });
const afterGrace = () => seed({ ended: { endedAt: iso(-9), graceEndsAt: iso(-2), stage: 'grace_over', droppedSeenAt: null }, currentPlan: 'starter', recap: { ...RECAP, starterDrops: STARTER_DROPS } }, starterOwn(), true);

test('The first open after the grace shows "You\'re now on Starter" once', { tag: '@portal.pilot.starter-moment' }, async ({ page, step }) => {
  await step('A tester whose grace ended two days ago opens MTB3A', async () => {
    await afterGrace().open(page, `/p/${OFFICE_A}`, 'en');
    const sheet = page.getByTestId('pilot-starter-sheet');
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText("You're now on Starter");
    await expect(sheet.locator('[data-scene="pilot-ended"]')).toBeVisible();
    await expect(sheet.getByTestId('pilot-recap-sheet-transactions')).toContainText('137 transactions recorded');
    await expect(sheet.getByTestId('pilot-recap-drops')).toContainText('Allocation numbers by hand');
    await expect(sheet.getByTestId('pilot-recap-drops')).toContainText('40 documents a month → 3');
    await expect(sheet.getByText('Nothing is deleted.')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Choose a plan' })).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Later' })).toBeVisible();
  });

  await step('Press Later, then reload', async () => {
    await page.getByRole('button', { name: 'Later' }).click();
    await expect(page.getByTestId('pilot-starter-sheet')).toHaveCount(0);
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('pilot-starter-sheet')).toHaveCount(0, { timeout: 5_000 });
  });

  await step('In Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => sessionStorage.clear());
    await afterGrace().open(page, `/p/${OFFICE_A}`, 'ar');
    await expect(page.getByRole('dialog')).toContainText('أنت الآن على برنامج البداية');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'the Starter sheet in Arabic at 375 px');
  });
});

test('A pilot tester\'s confirmed payment opens Billing on the pilot-kept scene', { tag: '@portal.pilot.pilot-kept' }, async ({ page, step }) => {
  const paid = { tier: 'BUSINESS', status: 'active', interval: 'year', currency: 'ILS', currentPeriodEnd: iso(365), cancelAtPeriodEnd: false, renewsAtListPrice: true, offer: null };
  const remember = () => page.evaluate(() => sessionStorage.setItem('mutaba3a-pilot-checkout', JSON.stringify({ plan: 'business', interval: 'year', offer: 'pilot', cohort: 'dec_2026', stage: 'd7' })));
  const comeBack = async (api: FakeApi, language: 'en' | 'ar', fresh = true, pilotStart = true) => {
    await api.open(page, `/p/${OFFICE_A}`, language, fresh ? undefined : { chooseLanguage: false });
    if (pilotStart) await remember();
    await page.goto(`/p/${OFFICE_A}?billing=true&checkout=success`);
  };
  const personal = () => seed({ subscription: paid, currentPlan: 'business' }, { ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'ACTIVE', source: 'STRIPE', tier: 'BUSINESS', until: iso(365) } });

  await step('A pilot tester with a personal profile comes back from Checkout', async () => {
    await comeBack(personal(), 'en');
    const kept = page.getByTestId('pilot-kept');
    await expect(kept).toBeVisible({ timeout: 20_000 });
    await expect(kept).toHaveAttribute('data-tone', 'playful');
    await expect(kept.locator('[data-part="sparkles"]')).toHaveCount(1);
    await expect(page.getByRole('dialog', { name: 'Billing' })).toBeVisible();
  });

  await step('Reload: the scene does not come back', async () => {
    await page.goto(`/p/${OFFICE_A}?billing=true&checkout=success`);
    await expect(page.getByRole('dialog', { name: 'Billing' })).toBeVisible();
    await expect(page.getByTestId('pilot-kept')).toHaveCount(0);
  });

  await step('A firm profile gets the same scene without sparkles', async () => {
    const firm = { ...office(OFFICE_A, 'Nour Firm'), firm: true, billing: { state: 'ACTIVE', source: 'STRIPE', tier: 'FIRM', until: iso(365) } } as StubProfile;
    await comeBack(seed({ subscription: { ...paid, tier: 'FIRM' }, currentPlan: 'firm' }, firm), 'en', false);
    await expect(page.getByTestId('pilot-kept')).toHaveAttribute('data-tone', 'restrained', { timeout: 20_000 });
  });

  await step('A Checkout that did not start from a pilot keeps only the banner', async () => {
    await comeBack(personal(), 'en', false, false);
    await expect(page.getByRole('dialog', { name: 'Billing' })).toBeVisible();
    await expect(page.getByTestId('pilot-kept')).toHaveCount(0);
  });

  await step('In Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await comeBack(personal(), 'ar');
    await expect(page.getByTestId('pilot-kept').locator('[data-scene-art="pilot-kept-rtl"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'the pilot-kept moment in Arabic at 375 px');
  });
});
