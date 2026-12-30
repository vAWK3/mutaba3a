import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, office, type StubProfile } from '../../support/portal';
import { FakeApi, category, expense, libraryReceipt } from '../../support/portalApi';
import { booksCheckWorld } from '../../support/booksCheckStub';
import { ReceiptEmailApi, PROFILE } from '../../support/receiptEmailApi';
import { ClientBooksApi, INVITE_TOKEN } from '../../support/clientBooksApi';
import { pickCategory } from '../../support/categoryPicker';
import { plansBody } from '../../support/signupDoor';
import { stubTurnstile } from '../../support/turnstile';
import { openProfileSheet, openYou, youRow } from '../../support/you';

/**
 * ADR-811, PAYMENTS_OPEN off, as production releases it: every screen a free or unpaid person can meet says where they
 * stand, leads nowhere to buy (no Subscribe, Upgrade, See plans, price or card) and leaves them a way on.
 */

const DAY = 86_400_000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const PHONE = { width: 375, height: 812 };
const OPEN_SOON = "Subscriptions aren't open yet.";
const CARRIED = '55555555-5555-4555-8555-555555555555';

/** A button or link that would lead to buying, in English and Arabic. */
const BUY_ACTION = /subscribe(?!d)\b|upgrade|see plans|choose a plan|add a card|^اشتراك$|اشترك|ترقية|اختيار البرنامج|عرض برامج/i;
/** Words that ask the person to buy. "Subscriptions aren't open yet" and «الاشتراك» (Billing's name) are not asks. */
const BUY_TEXT = /\bsubscribe\b|upgrade|see plans|choose a plan|add a card|اشترك|تشترك|الترقية|اختيار البرنامج|عرض برامج/i;

async function nothingToBuy(page: Page) {
  await expect(page.getByRole('button', { name: BUY_ACTION })).toHaveCount(0);
  await expect(page.getByRole('link', { name: BUY_ACTION })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(BUY_TEXT);
  for (const dialog of await page.getByRole('dialog').all()) await expect(dialog).not.toContainText(/[₪$]\s?\d|\d\s?[₪$]/);
}

const billingDrawer = (page: Page, language: 'en' | 'ar' = 'en') => page.getByRole('dialog', { name: language === 'ar' ? 'الاشتراك' : 'Billing' });
const personal: StubProfile = { ...office(OFFICE_B, 'Personal'), type: 'PERSONAL', personalDefault: true };

/** GET /v1/billing as the server answers it with payments closed: no plans, no offer; the old catalog may still ride. */
function closedBilling(coveredProfileIds: string[], over: Record<string, unknown> = {}) {
  return {
    configured: true,
    paymentsOpen: false,
    subscription: null,
    canManage: false,
    trial: null,
    catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL', 'JO'] },
    coveredProfileIds,
    offer: null,
    yearlySwitch: null,
    plans: [],
    ...over,
  };
}

// ---- The pilot ----

const RECAP = { from: iso(-40), to: iso(0), transactions: 137, allocationNumbers: 41, minutesSaved: 400, rows: [], starterDrops: [] };
const DROPS = [{ key: 'documents', used: 40, starterCap: 3 }];

function pilotBilling(shape: { pilot?: { stage: string; endsAt: string }; ended?: Record<string, unknown>; currentPlan?: string; drops?: typeof DROPS }) {
  return closedBilling([OFFICE_A], {
    currentPlan: shape.currentPlan ?? 'business',
    starter: { chosenAt: null, canContinueFree: false },
    pilot: shape.pilot
      ? { cohort: 'dec-2026', startedAt: iso(-40), endsAt: shape.pilot.endsAt, welcomeSeenAt: iso(-39), firstScanAt: null, firstInvoiceAt: null, watchConsentAt: null, pricesExpected: false, plans: [], stage: shape.pilot.stage }
      : null,
    pilotEnded: shape.ended ? { cohort: 'dec-2026', ...shape.ended } : null,
    pilotRecap: { ...RECAP, starterDrops: shape.drops ?? [] },
  });
}
const tester = (until: string | null): StubProfile => ({ ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until } });

test('Payments closed, a running pilot: the Home line and the recap sheet lead to the plan, with nothing to buy', { tag: '@portal.payments-closed.pilot-running' }, async ({ page, step }) => {
  const api = (days: number, moments = false) => new FakeApi({ home: {}, profiles: [tester(iso(days))], clients: 1, billing: pilotBilling({ pilot: { stage: days > 7 ? 'd30' : 'd7', endsAt: iso(days) } }), moments });

  await step('A tester with 25 days left opens Home: the line says when the pilot ends, with View the plan', async () => {
    await api(25).open(page, `/p/${OFFICE_A}`);
    const line = page.getByTestId('pilot-end-line');
    await expect(line).toContainText(/^Pilot · ends /);
    await expect(line.getByRole('button', { name: 'View the plan' })).toBeVisible();
    await nothingToBuy(page);
  });

  await step('View the plan: the pilot panel with its end, the recap and Write to us, no plans and no price', async () => {
    await page.getByTestId('pilot-end-line').getByRole('button', { name: 'View the plan' }).click();
    const drawer = billingDrawer(page);
    await expect(drawer.getByTestId('pilot-recap-transactions')).toHaveText('137 transactions recorded');
    await expect(drawer.getByTestId('pilot-write-to-us')).toBeVisible();
    await expect(drawer.getByTestId('pilot-plans')).toHaveCount(0);
    await nothingToBuy(page);
  });

  await step('With 6 days left the recap opens as a sheet, with Later and View the plan', async () => {
    await page.evaluate(() => sessionStorage.clear());
    await api(6, true).open(page, `/p/${OFFICE_A}`, 'en', { chooseLanguage: false });
    await expect(page.getByTestId('pilot-recap-sheet-transactions')).toContainText('137 transactions recorded');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Later' })).toBeVisible();
    await nothingToBuy(page);
    await page.getByRole('dialog').getByRole('button', { name: 'View the plan' }).click();
    await expect(billingDrawer(page).getByTestId('pilot-recap')).toBeVisible();
    await nothingToBuy(page);
  });

  await step('In Arabic on a phone the sheet fits and has nothing to buy; Later closes it', async () => {
    await page.setViewportSize(PHONE);
    await page.evaluate(() => sessionStorage.clear());
    await api(6, true).open(page, `/p/${OFFICE_A}`, 'ar');
    await expect(page.getByTestId('pilot-recap-sheet')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'عرض الاشتراك' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'the recap sheet in Arabic on a phone');
    await nothingToBuy(page);
    await page.getByRole('dialog').getByRole('button', { name: 'لاحقًا' }).click();
    await expect(page.getByTestId('pilot-recap-sheet')).toHaveCount(0);
  });
});

test('Payments closed, the pilot ended: the grace line, Billing and the Starter sheet say where the person stands', { tag: '@portal.payments-closed.pilot-ended' }, async ({ page, step }) => {
  const grace = () => new FakeApi({ home: {}, profiles: [tester(iso(5))], clients: 1, billing: pilotBilling({ ended: { endedAt: iso(-2), graceEndsAt: iso(5), stage: 'grace' } }) });
  const starterOwn: StubProfile = { ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null } as unknown as Billing };
  const after = () => new FakeApi({ home: {}, profiles: [starterOwn], clients: 1, billing: pilotBilling({ ended: { endedAt: iso(-9), graceEndsAt: iso(-2), stage: 'grace_over', droppedSeenAt: null }, currentPlan: 'starter', drops: DROPS }), moments: true });

  await step('Two days after the end, Home says Pilot ended and when Starter begins', async () => {
    await grace().open(page, `/p/${OFFICE_A}`);
    await expect(page.getByTestId('pilot-end-line')).toContainText(/^Pilot ended · Starter on /);
    await nothingToBuy(page);
  });

  await step('View the plan: Billing says the same and that subscriptions aren’t open yet', async () => {
    await page.getByTestId('pilot-end-line').getByRole('button', { name: 'View the plan' }).click();
    const drawer = billingDrawer(page);
    await expect(drawer.getByRole('heading', { name: /^Pilot ended · Starter on / })).toBeVisible();
    await expect(drawer.getByText(OPEN_SOON)).toBeVisible();
    await nothingToBuy(page);
  });

  await step('After the grace, "You’re now on Starter" shows once, with what Starter keeps and Later', async () => {
    await page.evaluate(() => sessionStorage.clear());
    await after().open(page, `/p/${OFFICE_A}`, 'en', { chooseLanguage: false });
    const sheet = page.getByTestId('pilot-starter-sheet');
    await expect(sheet.getByTestId('pilot-recap-drops')).toContainText('40 documents a month → 3');
    await expect(sheet.getByText('Nothing is deleted.')).toBeVisible();
    await nothingToBuy(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Later' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

// ---- Starter ----

test('Payments closed, Starter’s month: Home’s lines, a refused document and a refused scan say when it resets', { tag: '@portal.payments-closed.starter-limits' }, async ({ page, step }) => {
  // MUT-2217: nothing is issued here, so the save-for-next sheet never shows.
  const starter = (seed: { documents?: number; scans?: number }) => new FakeApi({ home: {}, profiles: [office(OFFICE_A, 'Nour Studio'), personal], clients: 1, invoicing: 'ready', receipts: [], starter: { ...seed, paymentsClosed: true } });

  await step('With 10 of 12 scans, Home counts them and says when the month resets', async () => {
    await starter({ scans: 10 }).open(page, `/p/${OFFICE_A}`);
    await expect(page.getByTestId('usage-near')).toContainText(/10 of 12 scans this month · Resets on/);
    await nothingToBuy(page);
  });

  await step('With 11 of 12, the nudge offers only Hide', async () => {
    await starter({ scans: 11 }).open(page, `/p/${OFFICE_A}`);
    const nudge = page.getByTestId('usage-nudge');
    await expect(nudge.getByText('1 scan left this month')).toBeVisible();
    await nothingToBuy(page);
    await nudge.getByRole('button', { name: 'Hide' }).click();
    await expect(nudge).toHaveCount(0);
  });

  await step('At 3 of 3 documents, Home says none are left and when it resets', async () => {
    await starter({ documents: 3 }).open(page, `/p/${OFFICE_A}`);
    await expect(page.getByTestId('usage-at_cap')).toContainText(/No documents left this month · Resets on/);
    await nothingToBuy(page);
  });

  await step('Issuing is refused with the day it opens again; Cancel closes the drawer', async () => {
    await starter({ documents: 3 }).open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(drawer.getByText("You've issued Starter's 3 documents this month")).toBeVisible();
    await expect(drawer.getByText(/^You can issue more on /)).toBeVisible();
    await nothingToBuy(page);
    await drawer.getByRole('button', { name: 'Cancel' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('A 13th scan is refused before the upload, and the expense can be added by hand', async () => {
    const api = starter({ scans: 12 });
    await api.open(page, `/p/${OFFICE_A}/expenses/receipts`);
    await page.getByTestId('receipts-upload-input').setInputFiles({ name: 'cafe.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff]) });
    const notice = page.getByTestId('plan-limit-notice');
    await expect(notice.getByText(/^You can scan again on /)).toBeVisible();
    await nothingToBuy(page);
    expect(api.calls('POST', /^\/v1\/receipts\/uploads$/)).toHaveLength(0);
    await notice.getByRole('button', { name: 'Add the expense by hand' }).click();
    await expect(page).toHaveURL(/newExpense=true/);
  });
});

test('Payments closed, Starter’s one business: pick the active one, and a second one is refused', { tag: '@portal.payments-closed.starter-businesses' }, async ({ page, step }) => {
  const two = new FakeApi({ home: {}, profiles: [office(OFFICE_A, 'Nour Studio'), office(CARRIED, 'Carried Studio'), personal], starter: { businesses: { active: [], readOnly: [OFFICE_A, CARRIED] }, paymentsClosed: true } });
  const pick = page.getByRole('dialog', { name: 'Choose your active business' });

  await step('Two businesses came over: the person must choose one, with no plans link', async () => {
    await two.open(page, `/p/${OFFICE_B}`);
    await expect(pick.getByTestId('pick-business-confirm')).toBeDisabled();
    await nothingToBuy(page);
  });

  await step('Keep Carried Studio active: the dialog closes', async () => {
    await pick.getByLabel('Carried Studio').check();
    await pick.getByRole('button', { name: 'Keep Carried Studio active' }).click();
    await expect(pick).toHaveCount(0);
  });

  await step('The other business says it is read-only, and Change switches it', async () => {
    await page.goto(`/p/${OFFICE_A}`);
    const banner = page.getByTestId('lapse-plan-limit');
    await expect(banner.getByText('Starter includes one business. The others stay read-only.')).toBeVisible();
    await nothingToBuy(page);
    await banner.getByRole('button', { name: 'Change' }).click();
    await expect(billingDrawer(page)).toBeVisible();
    await nothingToBuy(page);
  });

  await step('With one business, Add a business reads 1 of 1 and cannot be pressed', async () => {
    const one = new FakeApi({ home: {}, profiles: [office(OFFICE_A, 'Nour Studio'), personal], starter: { businessCaps: true, paymentsClosed: true } });
    await one.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
    const row = youRow(page, 'Add a business');
    await expect(row).toContainText('1 of 1 businesses');
    await expect(row).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('new-profile-change-plan')).toHaveCount(0);
    await nothingToBuy(page);
  });

  await step('Opened from its address, New profile says Starter includes one business', async () => {
    const one = new FakeApi({ home: {}, profiles: [office(OFFICE_A, 'Nour Studio'), personal], starter: { paymentsClosed: true } });
    await one.open(page, `/p/${OFFICE_A}?newProfile=true`);
    const drawer = page.getByRole('dialog', { name: 'New profile' });
    await expect(drawer.getByTestId('plan-limit-notice').getByText('Starter includes one business')).toBeVisible();
    await nothingToBuy(page);
  });
});

test('Payments closed, Starter’s Tax Authority step says subscriptions aren’t open and can be left', { tag: '@portal.payments-closed.starter-tax-authority' }, async ({ page, step }) => {
  const setupPath = `/p/${OFFICE_A}/profiles/${OFFICE_A}/invoicing`;
  const taStep = page.getByTestId('tax-authority-step');
  const openStep = async (connected: boolean) => {
    const api = new FakeApi({ home: {}, profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', taxAuthority: { plan: 'starter', connected }, starter: { paymentsClosed: true } });
    await api.open(page, setupPath);
    await page.getByTestId('letterhead').getByRole('button', { name: /^Step 5:/ }).click();
  };

  await step('Open Invoicing, step 5: it says subscriptions aren’t open yet, with no button to press', async () => {
    await openStep(false);
    await expect(taStep.getByText(OPEN_SOON)).toBeVisible();
    await expect(taStep.getByTestId('tax-authority-connect')).toHaveCount(0);
    await nothingToBuy(page);
  });

  await step('Later leaves the step', async () => {
    await taStep.getByRole('button', { name: 'Later' }).click();
    await expect(taStep).toHaveCount(0);
  });

  await step('A connection made earlier can still be disconnected', async () => {
    await openStep(true);
    await expect(taStep.getByText(OPEN_SOON)).toBeVisible();
    await nothingToBuy(page);
    await taStep.getByRole('button', { name: 'Disconnect' }).click();
    await expect(taStep).toHaveAttribute('data-state', 'none');
  });
});

test('Payments closed, on a free plan: Books check, receipts by email and AI reading say where they stand', { tag: '@portal.payments-closed.starter-paid-features' }, async ({ page, step }) => {
  const groceries = category(1, 'Office');
  const profiles = [office(OFFICE_A, 'Nour Studio'), personal];

  await step('Books check shows the counts and "On paid plans", with no button to plans', async () => {
    const api = new FakeApi({ home: {}, profiles, categories: [groceries], receipts: [], booksCheck: booksCheckWorld({ access: 'counts', counts: { R1: 2, R2: 0, R3: 3, R4: 4, R5: 5, R6: 0, R7: 1 } }), starter: { paymentsClosed: true } });
    await api.open(page, `/p/${OFFICE_A}/check`);
    await expect(page.getByText('15 to fix')).toBeVisible();
    await expect(page.getByText('On paid plans', { exact: true })).toBeVisible();
    await nothingToBuy(page);
  });

  await step('With the week’s AI reads used, one line says when they come back', async () => {
    const api = new FakeApi({ home: {},
      profiles,
      categories: [groceries],
      starter: { paymentsClosed: true },
      receiptAi: { on: true, ask: null, cap: { used: 3, limit: 3, level: 'at_cap', resetsOn: '2027-01-03', window: 'week' } },
      receipts: [libraryReceipt(1, { filename: 'cafe.jpg', suggested: { readerVersion: 'ocr-1', date: { value: '2026-10-24', source: 'ocr', confidence: 0.9 } }, aiSkipped: 'limit' })],
    });
    await api.open(page, `/p/${OFFICE_A}/expenses/receipts?status=all`);
    await page.getByRole('link', { name: 'Open cafe.jpg' }).click();
    await expect(page.getByTestId('receipt-ai-limit')).toContainText(/This week's AI reads are used · Resets/);
    await nothingToBuy(page);
    await expect(page.getByLabel('Supplier')).toBeEditable();
  });

  await step('Settings › Ways to log: receipts by email says "On paid plans", and closes', async () => {
    const api = new ReceiptEmailApi({ starter: true, paymentsClosed: true });
    await api.open(page, `/p/${PROFILE}/settings/ways`);
    await page.getByRole('button', { name: /Receipts by email/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Receipts by email' });
    await expect(drawer.getByText('On paid plans', { exact: true })).toBeVisible();
    await nothingToBuy(page);
    await drawer.getByRole('button', { name: 'Close' }).first().click();
    await expect(drawer).toHaveCount(0);
  });
});

// ---- Trials ----

type Billing = NonNullable<StubProfile['billing']>;
const trialOf = (endsAt: string, lockAt: string) => ({ startedAt: iso(-20), endsAt, lockAt });

function trialWorld(state: Billing['state'], until: string | null, extra: { standing?: 'read-only' | 'locked' } = {}) {
  const profile: StubProfile = { ...office(OFFICE_A, 'Nour Studio'), personalDefault: true, billing: { state, source: 'TRIAL', tier: 'SOLO', until } };
  const endsAt = state === 'ACTIVE' ? until! : iso(-6);
  return new FakeApi({ home: {}, profiles: [profile], expenses: [expense(1, { amount: '45.50', title: 'Office supplies' })], billing: closedBilling([OFFICE_A], { trial: trialOf(endsAt, iso(24)) }), ...(extra.standing ? { billingStanding: extra.standing } : {}) });
}

test('Payments closed, a running trial: the Home line and Billing give the days left and nothing to buy', { tag: '@portal.payments-closed.trial' }, async ({ page, step }) => {
  const endsAt = iso(9.5);

  await step('Home’s line says the days left, with only Hide', async () => {
    await trialWorld('ACTIVE', endsAt).open(page, `/p/${OFFICE_A}`);
    const line = page.getByRole('region', { name: 'Your free trial' });
    await expect(line).toHaveText('10 days left in your free trial · Hide for 3 days');
    await nothingToBuy(page);
  });

  await step('You › Account › Billing: the days left and that subscriptions aren’t open yet', async () => {
    await openYou(page, 'plan');
    const drawer = billingDrawer(page);
    await expect(drawer.getByRole('heading', { name: '10 days left in your free trial' })).toBeVisible();
    await expect(drawer.getByText(OPEN_SOON)).toBeVisible();
    await nothingToBuy(page);
  });

  await step('The website’s plan address opens the same Billing, with no step for plans', async () => {
    await trialWorld('ACTIVE', endsAt).open(page, '/choose-plan?plan=solo&period=year');
    await expect(billingDrawer(page).getByText(OPEN_SOON)).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Subscribe' })).toHaveCount(0);
    await nothingToBuy(page);
  });
});

test('Payments closed, an ended trial: read-only, then locked, with the records still to download', { tag: '@portal.payments-closed.trial-ended' }, async ({ page, step }) => {
  await step('The read-only banner offers Billing and Download my records', async () => {
    await trialWorld('READ_ONLY', iso(10), { standing: 'read-only' }).open(page, `/p/${OFFICE_A}`);
    const banner = page.getByRole('region', { name: 'Your plan' });
    await expect(banner.getByText('This profile is read-only')).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Download my records' })).toBeVisible();
    await nothingToBuy(page);
    await banner.getByRole('button', { name: 'Billing' }).click();
    const drawer = billingDrawer(page);
    await expect(drawer.getByRole('heading', { name: 'Your free trial has ended' })).toBeVisible();
    await expect(drawer.getByText(OPEN_SOON)).toBeVisible();
    await nothingToBuy(page);
  });

  await step('Locked: the page says the plan has ended; Billing and Download my records work', async () => {
    await trialWorld('LOCKED', null, { standing: 'locked' }).open(page, `/p/${OFFICE_A}/expenses`);
    await expect(page.getByRole('heading', { name: 'Your plan has ended' })).toBeVisible();
    await nothingToBuy(page);
    await page.getByRole('button', { name: 'Billing' }).click();
    await expect(billingDrawer(page).getByText(OPEN_SOON)).toBeVisible();
    await nothingToBuy(page);
    await billingDrawer(page).getByRole('button', { name: 'Close' }).first().click();
    await page.getByRole('button', { name: 'Download my records' }).click();
    await expect(page.getByRole('dialog', { name: 'Your data' })).toBeVisible();
  });

  await step('In Arabic on a phone: the locked page, then a read-only profile with no plan', async () => {
    await page.setViewportSize(PHONE);
    const locked: Billing = { state: 'LOCKED', source: 'TRIAL', tier: 'SOLO', until: null };
    const none: Billing = { state: 'READ_ONLY', source: 'NONE', tier: null, until: null };
    const api = new FakeApi({ home: {}, profiles: [{ ...office(OFFICE_A, 'استوديو نور'), billing: locked }, { ...office(OFFICE_B, 'مكتب المحاماة'), billing: none }], billingStanding: 'read-only', billing: closedBilling([OFFICE_A, OFFICE_B]) });
    await api.open(page, `/p/${OFFICE_A}`, 'ar');
    await expect(page.getByRole('heading', { name: 'انتهى اشتراكك' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'تنزيل سجلاتي' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'the locked page in Arabic on a phone');
    await nothingToBuy(page);
    await page.goto(`/p/${OFFICE_B}`);
    await expect(page.getByRole('region', { name: 'برنامج اشتراكك' }).getByText('هذا الملف للقراءة فقط')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'the read-only banner in Arabic on a phone');
    await nothingToBuy(page);
  });

  await step('A profile with no plan: Billing says once that subscriptions aren’t open yet', async () => {
    const none: StubProfile = { ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'READ_ONLY', source: 'NONE', tier: null, until: null } };
    await page.setViewportSize({ width: 1280, height: 800 });
    await new FakeApi({ home: {}, profiles: [none], billingStanding: 'read-only', billing: closedBilling([OFFICE_A]) }).open(page, `/p/${OFFICE_A}?billing=true`);
    await expect(billingDrawer(page).getByText(OPEN_SOON)).toHaveCount(1);
    await nothingToBuy(page);
  });
});

test('Payments closed, a trial ends while a form is open: saving is refused and what was typed stays', { tag: '@portal.payments-closed.refused-write' }, async ({ page, step }) => {
  const profile: StubProfile = { ...office(OFFICE_A, 'Nour Studio'), personalDefault: true, billing: { state: 'ACTIVE', source: 'TRIAL', tier: 'SOLO', until: iso(1) } };
  const api = new FakeApi({ home: {}, profiles: [profile], categories: [category(1, 'Office supplies')], billing: closedBilling([OFFICE_A], { trial: trialOf(iso(1), iso(31)) }) });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });

  await step('During the trial, start recording an expense', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await expect(page.getByRole('region', { name: 'Your free trial' })).toBeVisible();
    await page.getByRole('link', { name: 'Expenses', exact: true }).first().click();
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await drawer.getByLabel('Amount').fill('45.50');
    await drawer.getByLabel('Title').fill('Printer paper');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
  });

  await step('The trial ends and Save is refused: the profile is read-only and the words stay', async () => {
    profile.billing = { state: 'READ_ONLY', source: 'TRIAL', tier: 'SOLO', until: iso(30) };
    await page.route('**/v1/expenses', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 402, contentType: 'application/json', body: JSON.stringify({ error: { code: 'SUBSCRIPTION_LAPSED', message: 'Lapsed', details: { profileId: OFFICE_A, state: 'READ_ONLY', source: 'TRIAL', until: iso(30) } } }) })
        : route.fallback(),
    );
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('This profile is read-only.').first()).toBeVisible();
    await expect(drawer.getByLabel('Amount')).toHaveValue('45.50');
    await expect(drawer.getByLabel('Title')).toHaveValue('Printer paper');
    await nothingToBuy(page);
  });
});

// ---- The accountant ----

test('Payments closed, a fourth client book: the invite says subscriptions aren’t open and can be left for later', { tag: '@portal.payments-closed.accountant-books' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [], freeBooksUsed: true, paymentsClosed: true });

  await step('With the three free client books used, open an invite: no country form, no price and no payment button', async () => {
    await api.open(page, `/accountant-invite#${INVITE_TOKEN}`);
    const card = page.locator('[data-state="needs-plan"]');
    await expect(card.getByText(OPEN_SOON)).toBeVisible();
    await expect(card.getByRole('combobox')).toHaveCount(0);
    await nothingToBuy(page);
  });

  await step('Not now leaves the invite for later', async () => {
    await page.getByRole('link', { name: /^Not now/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[data-state="needs-plan"]')).toHaveCount(0);
    expect(api.calls('POST', '/v1/accountant-invites/accept')).toHaveLength(0);
  });
});

// ---- Sign-up ----

/** GET /v1/plans with payments closed: the limits, no paid price and nothing paid on sale. */
const closedPlans = () => {
  const body = plansBody('priced');
  return { ...body, plans: body.plans.map((p) => ({ ...p, onSale: p.plan === 'starter', prices: null, launch: null })) };
};

test('Payments closed, sign-up has no plan picker, from the website’s "choose" address too', { tag: '@portal.payments-closed.signup' }, async ({ page, step }) => {
  const api = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], signedIn: false, doors: { signup: true, recovery: true, signInCode: true, emailFirstSignIn: true } });
  const beforeGoto = () => page.route('**/v1/plans', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(closedPlans()) }));
  const plainForm = async () => {
    await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(page.getByTestId('signup-plans')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Next' })).toBeVisible();
    await nothingToBuy(page);
  };

  await step('Open /signup: email and terms only, no plans and no price', async () => {
    await stubTurnstile(page, 'pass');
    await api().open(page, '/signup', 'en', { chooseLanguage: true, beforeGoto });
    await plainForm();
  });

  await step('The website’s Pro address opens the same plain sign-up', async () => {
    await api().open(page, '/choose-plan?plan=solo&period=year', 'en', { beforeGoto });
    await expect(page).toHaveURL(/\/signup/);
    await plainForm();
  });

  await step('Type an email, accept the terms and press Next: check your email', async () => {
    await page.getByLabel('Email', { exact: true }).fill('rana@studio.example');
    await page.getByRole('checkbox', { name: /Terms of service/ }).check();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  });
});
