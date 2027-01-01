import { test, expect } from '../../support/qa';
import { OFFICE_A, OFFICE_B, office } from '../../support/portal';
import { FakeApi, expense } from '../../support/portalApi';
import { openYou } from '../../support/you';
import { attachScreenshot } from '../../support/brand';

/**
 * MUT-362 (design review DR4/DR5): Settings › Billing on a server without Stripe or GA prices. The live sandbox
 * always has prices, so this state is shown with the API stubbed; the paying flows run in portal-live.
 */

const DAY = 24 * 60 * 60 * 1000;

test('Before Stripe or the GA prices are set, Billing says subscriptions aren’t open yet and offers no Subscribe', { tag: '@portal.billing.open-soon' }, async ({ page, step }) => {
  const trialEnds = new Date(Date.now() + 9 * DAY).toISOString();
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'ACTIVE', source: 'TRIAL', tier: 'SOLO', until: trialEnds } }] });
  await api.open(page, `/p/${OFFICE_A}`);
  // After open: the later route wins over the fake's catch-all.
  await page.route('**/v1/billing', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: false,
        subscription: null,
        canManage: false,
        trial: { startedAt: new Date(Date.now() - 5 * DAY).toISOString(), endsAt: trialEnds, lockAt: new Date(Date.now() + 25 * DAY).toISOString() },
        catalog: { ILS: null, USD: null },
        countries: { consumer: [], customTaxId: ['IL', 'JO'] },
        coveredProfileIds: [OFFICE_A],
      }),
    }),
  );

  const drawer = await step('Open Billing from Settings › Plan', async () => {
    await openYou(page, 'plan');
    return page.getByRole('dialog', { name: 'Billing' });
  });
  await step('See the trial first, and that subscriptions aren’t open yet', async () => {
    await expect(drawer.getByRole('heading', { name: '9 days left in your free trial' })).toBeVisible();
    await expect(drawer.getByText("Subscriptions aren't open yet.")).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Subscribe' })).toHaveCount(0);
    await expect(drawer.getByText(/₪|\$/)).toHaveCount(0);
  });
});

/**
 * MUT-361 (ADR-181): the lapse gate as the portal shows it. /v1/me carries each profile's billing and the person's
 * standing; Settings › Billing is stubbed so Subscribe can be offered. The server's own refusals run in portal-live.
 */
type Billing = { state: 'ACTIVE' | 'GRACE' | 'READ_ONLY' | 'LOCKED'; source: 'MALAFAT' | 'OPERATOR' | 'STRIPE' | 'TRIAL' | 'NONE'; tier: 'SOLO' | null; until: string | null; paused?: boolean; onBill?: boolean };
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const PHONE = { width: 375, height: 812 };

/** GET /v1/billing with GA prices, covering these profiles (served by the fake from the first request). */
function billingOverview(coveredProfileIds: string[]) {
  return {
    configured: true,
    subscription: null,
    canManage: false,
    trial: { startedAt: inDays(-20), endsAt: inDays(-6), lockAt: inDays(10) },
    catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL', 'JO'] },
    coveredProfileIds,
  };
}

function withReceipt() {
  const e = expense(1, { amount: '45.50', title: 'Office supplies' });
  return { ...e, receipts: [{ id: '66666666-0000-4000-8000-000000000001', expenseId: e.id, filename: 'supplies.pdf', mimeType: 'application/pdf', sizeBytes: 12, status: 'READY' as const, uploadedByUserId: '99999999-9999-4999-8999-999999999999', createdAt: '2026-10-01T09:00:00.000Z', completedAt: '2026-10-01T09:00:00.000Z' }] };
}

test('A profile whose trial ended is read-only, with Subscribe, the lock date and Download my records', { tag: '@portal.billing.read-only' }, async ({ page, step }) => {
  const billing: Billing = { state: 'READ_ONLY', source: 'TRIAL', tier: 'SOLO', until: inDays(10) };
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing }], expenses: [withReceipt()], billingStanding: 'read-only', billing: billingOverview([OFFICE_A]) });
  await api.open(page, `/p/${OFFICE_A}/expenses`);

  const banner = page.getByRole('region', { name: 'Your plan' });
  await step('Open Expenses on day 20 of a trial that never got a card', async () => {
    await expect(banner.getByText('This profile is read-only')).toBeVisible();
    await expect(banner.getByText(/Your free trial has ended\..*the profile locks\./)).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Download my records' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record expense' })).toHaveCount(0);
  });
  await step('Open an expense', async () => {
    await page.getByRole('table', { name: 'Expenses' }).getByText('Office supplies').click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('This profile is read-only.')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Add receipt' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Download' })).toBeEnabled();
    await expect(drawer.locator('input').first()).toBeDisabled();
    await drawer.getByRole('button', { name: 'Close' }).first().click();
  });
  await step('Press Subscribe on the banner', async () => {
    await banner.getByRole('button', { name: 'Subscribe' }).click();
    await expect(page).toHaveURL(/billing=true/);
    await expect(page).toHaveURL(/step=subscribe/);
  });
});

test('From day 30 an unpaid trial is locked to one page, Subscribe or download your records', { tag: '@portal.billing.locked' }, async ({ page, step }) => {
  const billing: Billing = { state: 'LOCKED', source: 'TRIAL', tier: 'SOLO', until: null };
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing }], expenses: [withReceipt()], billingStanding: 'locked', billing: billingOverview([OFFICE_A]) });
  await api.open(page, `/p/${OFFICE_A}/expenses`);

  await step('Sign in on day 31', async () => {
    await expect(page.getByRole('heading', { name: 'Subscribe or download your records' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: /sections/i }).getByRole('link')).toHaveText(['Business']);
    expect(api.calls('GET', /\/v1\/expenses$/)).toHaveLength(0);
  });
  await step('Press Download my records', async () => {
    await page.getByRole('button', { name: 'Download my records' }).click();
    await expect(page).toHaveURL(/yourData=true/);
    await expect(page.getByRole('dialog', { name: 'Your data' })).toBeVisible();
    await page.getByRole('dialog', { name: 'Your data' }).getByRole('button', { name: 'Close' }).first().click();
  });
  await step('Press Subscribe', async () => {
    await page.getByRole('button', { name: 'Subscribe' }).click();
    await expect(page).toHaveURL(/step=subscribe/);
  });
});

test('The locked screen and the read-only banner read right to left in Arabic on a 375px phone', { tag: '@portal.billing.locked-arabic-phone' }, async ({ page, step }) => {
  await page.setViewportSize(PHONE);
  const locked: Billing = { state: 'LOCKED', source: 'TRIAL', tier: 'SOLO', until: null };
  const readOnly: Billing = { state: 'READ_ONLY', source: 'NONE', tier: null, until: null };
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'استوديو نور'), billing: locked }, { ...office(OFFICE_B, 'مكتب المحاماة'), billing: readOnly }], billingStanding: 'read-only', billing: billingOverview([OFFICE_A, OFFICE_B]) });
  await api.open(page, `/p/${OFFICE_A}`, 'ar');
  const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  await step('Look at the locked profile', async () => {
    await expect(page.getByRole('heading', { name: 'الاشتراك أو تنزيل سجلاتك' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    const subscribe = page.getByRole('button', { name: 'اشتراك' });
    const download = page.getByRole('button', { name: 'تنزيل سجلاتي' });
    const [a, b] = [await subscribe.boundingBox(), await download.boundingBox()];
    expect(a && b && Math.abs(a.width - b.width) < 2 && a.y < b.y).toBe(true);
    expect(await noSideScroll()).toBe(true);
  });
  await step('Switch to the read-only one', async () => {
    await page.goto(`/p/${OFFICE_B}`);
    const banner = page.getByRole('region', { name: 'برنامج اشتراكك' });
    await expect(banner.getByText('هذا الملف للقراءة فقط')).toBeVisible();
    await expect(banner.getByRole('button', { name: 'اشتراك' })).toBeVisible();
    expect(await noSideScroll()).toBe(true);
  });
});

test('A failed payment shows a warning with Update your card, and nothing is refused', { tag: '@portal.billing.grace' }, async ({ page, step }) => {
  const billing: Billing = { state: 'GRACE', source: 'STRIPE', tier: 'SOLO', until: inDays(3) };
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing }], billingStanding: 'open', billing: billingOverview([OFFICE_A]) });
  await api.open(page, `/p/${OFFICE_A}/expenses`);
  const banner = page.getByRole('region', { name: 'Your plan' });

  await step('Open Expenses while Stripe retries a failed payment', async () => {
    await expect(banner.getByText("We couldn't take your last payment")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record expense' }).first()).toBeVisible();
  });
  await step('Press Update your card', async () => {
    await banner.getByRole('button', { name: 'Update your card' }).click();
    await expect(page.getByRole('dialog', { name: 'Billing' })).toBeVisible();
  });
});

test('A cancelled subscription leaves the profile read-only for good, and says it never locks', { tag: '@portal.billing.paid-lapse' }, async ({ page, step }) => {
  const billing: Billing = { state: 'READ_ONLY', source: 'STRIPE', tier: 'SOLO', until: null };
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing }], billingStanding: 'read-only', billing: billingOverview([OFFICE_A]) });
  await api.open(page, `/p/${OFFICE_A}/receivables`);

  await step('Open the Owed list after the subscription ended', async () => {
    const banner = page.getByRole('region', { name: 'Your plan' });
    await expect(banner.getByText(/^Your subscription has ended\. Subscribe again to keep going\.$/)).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Subscribe' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add income' })).toHaveCount(0);
  });
});

// MUT-2813: the one Barmajiyat bill wasn't paid in time.
test("A business whose bill is unpaid is read-only; its owner gets the bill, a bookkeeper isn't told why", { tag: '@portal.billing.unpaid-bill' }, async ({ page, step }) => {
  const billing: Billing = { state: 'READ_ONLY', source: 'NONE', tier: null, until: null, onBill: true };
  const bill = {
    profileId: OFFICE_A,
    name: 'Nour Studio',
    plan: 'solo' as const,
    readOnly: true,
    billPage: true,
    line: { interval: 'month' as const, amountMinor: 3900, totalMinor: 4602, currency: 'ILS' as const, renewsOn: '2027-02-01' },
    meters: [],
    staffLimit: null,
    packs: [],
  };
  const banner = page.getByRole('region', { name: 'Your plan' });

  await step('The owner opens Expenses: read-only, with a way to the bill', async () => {
    const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing }], billingStanding: 'read-only', starter: { paymentsClosed: false, businessBills: [bill] } });
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(banner.getByText('This profile is read-only')).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Manage billing' })).toHaveAttribute('href', new RegExp(`business=${OFFICE_A}`));
    await expect(page.getByRole('button', { name: 'Record expense' })).toHaveCount(0);
  });
  await step('Someone who does not pay the bill opens the same page: read-only, and nothing about paying', async () => {
    const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing }], billingStanding: 'read-only', billing: billingOverview([]) });
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(banner.getByText('This profile is read-only')).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Download my records' })).toBeVisible();
    await expect(banner.getByText(/subscribe|pay|bill/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Record expense' })).toHaveCount(0);
  });
});

test('On Owed, a running trial is one quiet line: the days left, Add a card and Hide for 3 days', { tag: '@portal.billing.trial-line' }, async ({ page, step }) => {
  const trialEnds = new Date(Date.now() + 9.5 * DAY).toISOString();
  const personal = { ...office(OFFICE_A, 'Personal'), personalDefault: true, type: 'PERSONAL' as const, billing: { state: 'ACTIVE', source: 'TRIAL', tier: 'SOLO', until: trialEnds } as Billing };
  const api = new FakeApi({ profiles: [personal] });
  const routeBilling = () =>
    page.route('**/v1/billing', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          configured: true,
          subscription: null,
          canManage: false,
          trial: { startedAt: new Date(Date.now() - 4 * DAY).toISOString(), endsAt: trialEnds, lockAt: new Date(Date.now() + 24 * DAY).toISOString() },
          catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } },
          countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL', 'JO'] },
          coveredProfileIds: [],
        }),
      }),
    );
  const line = page.getByRole('region', { name: 'Your free trial' });

  await step('Open Owed during the trial: one muted line, no icon, no box and no end date (MUT-426 D4)', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await routeBilling();
    await page.reload();
    await expect(line.getByRole('button', { name: 'Add a card' })).toBeVisible();
    await expect(line).toHaveText('10 days left in your free trial · Add a card · Hide for 3 days');
    await expect(line.locator('p')).toHaveCount(1);
    await expect(line.locator('svg')).toHaveCount(0);
    expect(await line.evaluate((el) => ({ border: getComputedStyle(el).borderTopStyle, background: getComputedStyle(el).backgroundColor }))).toEqual({ border: 'none', background: 'rgba(0, 0, 0, 0)' });
    await attachScreenshot(page, 'portal-trial-line-en');
  });

  await step('Add a card opens Billing’s Subscribe step', async () => {
    await line.getByRole('button', { name: 'Add a card' }).click();
    await expect(page).toHaveURL(/billing=true&step=subscribe/);
    await page.keyboard.press('Escape');
  });

  await step('On a 375px phone in Arabic it still reads as one line of text, right to left', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, `/p/${OFFICE_A}`, 'ar');
    await routeBilling();
    await page.reload();
    const arLine = page.getByRole('region', { name: 'تجربتك المجانية' });
    await expect(arLine.getByRole('button', { name: 'إخفاء لمدة 3 أيام' })).toBeVisible();
    await expect(arLine.locator('p')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await attachScreenshot(page, 'portal-trial-line-ar-375');
  });
});

/** MUT-532: a monthly list-price plan, as GET /v1/billing shows it; `pause` as the mirror holds it. */
function monthlyPlan(coveredProfileIds: string[], pause: { from: string; until: string | null } | null = null) {
  return {
    ...billingOverview(coveredProfileIds),
    trial: null,
    canManage: true,
    subscription: { tier: 'SOLO', status: 'active', interval: 'month', currency: 'ILS', currentPeriodEnd: inDays(12), cancelAtPeriodEnd: false, renewsAtListPrice: true, offer: null, pause },
  };
}

test('A paused plan’s profile says it is paused until it restarts, with Resume now, never “ended”', { tag: '@portal.billing.paused-banner' }, async ({ page, step }) => {
  const billing: Billing = { state: 'READ_ONLY', source: 'STRIPE', tier: 'SOLO', until: inDays(40), paused: true };
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing }], billingStanding: 'read-only', billing: monthlyPlan([OFFICE_A], { from: inDays(-3), until: inDays(40) }) });
  await api.open(page, `/p/${OFFICE_A}/expenses`);
  const banner = page.getByRole('region', { name: 'Your plan' });

  await step('Open Expenses while the plan is paused', async () => {
    await expect(banner.getByText('Paused', { exact: true })).toBeVisible();
    await expect(banner.getByText(/^Your plan is paused until .+\.$/)).toBeVisible();
    await expect(banner.getByText(/has ended/)).toHaveCount(0);
    await expect(banner.getByRole('button', { name: 'Subscribe' })).toHaveCount(0);
    await expect(banner.getByRole('button', { name: 'Download my records' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record expense' })).toHaveCount(0);
  });
  await step('Press Resume now on the banner: Billing says paused until, with Resume now', async () => {
    await banner.getByRole('button', { name: 'Resume now' }).click();
    const drawer = page.getByRole('dialog', { name: 'Billing' });
    await expect(drawer.getByRole('heading', { name: /^Paused until / })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Resume now' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Cancel plan' })).toHaveCount(0);
  });
});

test('The cancel flow reads right to left in Arabic on a 375px phone, every step', { tag: '@portal.billing.cancel-rtl-375' }, async ({ page, step }) => {
  await page.setViewportSize(PHONE);
  const billing: Billing = { state: 'ACTIVE', source: 'STRIPE', tier: 'SOLO', until: inDays(12) };
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'استوديو نور'), billing }], billingStanding: 'open', billing: monthlyPlan([OFFICE_A]) });
  await api.open(page, `/p/${OFFICE_A}?billing=true`, 'ar');
  const offers = {
    endsOn: inDays(12),
    pause: { options: [1, 2, 3].map((months) => ({ months, from: inDays(12), until: inDays(12 + 30 * months) })) },
    stayOffer: { percentOff: 50, months: 2, currency: 'ILS', monthlyAmount: 1950, listAmount: 3900 },
  };
  let retention: unknown = offers;
  await page.route('**/v1/billing/retention', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(retention) }));
  const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const flow = page.getByRole('dialog', { name: 'إلغاء الاشتراك' });

  await step('Press إلغاء الاشتراك: why, right to left', async () => {
    await page.getByRole('dialog', { name: 'الاشتراك' }).getByRole('button', { name: 'إلغاء الاشتراك' }).click();
    await expect(flow.getByRole('heading', { name: 'لماذا تريد الإلغاء؟' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    expect(await noSideScroll()).toBe(true);
    await attachScreenshot(page, 'portal-cancel-why-ar-375');
  });
  await step('Pick a reason and press متابعة: the pause step', async () => {
    await flow.getByRole('radio', { name: 'السعر مرتفع' }).check();
    await page.getByRole('button', { name: 'متابعة' }).click();
    await expect(flow.getByRole('heading', { name: 'ما رأيك بإيقاف مؤقت بدل الإلغاء؟' })).toBeVisible();
    await expect(flow.getByRole('radio', { name: /^شهران، يعود في / })).toBeVisible();
    expect(await noSideScroll()).toBe(true);
    await attachScreenshot(page, 'portal-cancel-pause-ar-375');
  });
  await step('Press لا، إكمال الإلغاء: the stay offer, amounts as ₪ figures', async () => {
    await page.getByRole('button', { name: 'لا، إكمال الإلغاء' }).click();
    await expect(flow.getByRole('heading', { name: 'ابقَ معنا بخصم 50% لمدة شهرين' })).toBeVisible();
    await expect(flow.locator('bdi.hp-amount', { hasText: '19.50' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^إبقاء اشتراكي بسعر / })).toBeVisible();
    expect(await noSideScroll()).toBe(true);
    await attachScreenshot(page, 'portal-cancel-stay-ar-375');
  });
  await step('With no offers, the flow goes from the reason to Confirm cancel', async () => {
    retention = { endsOn: inDays(12), pause: null, stayOffer: null };
    await page.goto(`/p/${OFFICE_A}?billing=true&step=cancel`);
    await flow.getByRole('radio', { name: 'سبب آخر' }).check();
    await page.getByRole('button', { name: 'متابعة' }).click();
    await expect(flow.getByRole('heading', { name: 'إلغاء اشتراكك؟' })).toBeVisible();
    await expect(flow.getByRole('button', { name: 'إبقاء اشتراكي' })).toBeVisible();
    await expect(flow.getByRole('button', { name: 'إلغاء الاشتراك' })).toBeVisible();
    expect(await noSideScroll()).toBe(true);
    await attachScreenshot(page, 'portal-cancel-confirm-ar-375');
  });
});
