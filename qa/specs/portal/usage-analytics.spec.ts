import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { EVENT_PATH, actAsPerson, type AnalyticsSpy, type SentEvent } from '../../support/posthog';
import { LANDING_HOME } from '../../support/landing';
import { openYou, openYouEnd } from '../../support/you';

/** MUT-2540: Sign out is a row of the Settings list itself. */
const signOutRow = (page: import('@playwright/test').Page) => page.locator('nav.hp-settings-list').getByRole('button', { name: /^Sign out/ });

/**
 * The portal's opt-in anonymous usage counts (MUT-155, ADR-090). The QA build
 * carries a dummy key (qa.config.mjs) and qa/support/posthog.ts answers every
 * PostHog host locally, so these specs read exactly what the portal would
 * send, and nothing leaves. The guard's every rule is unit-tested in
 * src/lib/analytics; this proves the real build asks first and wires it.
 */

const PROMPT = 'Share usage counts?';
const SHARE = 'Share';
// You › App's switch (MUT-1115: the label is its own string)
const TURN_ON = 'Share usage counts';

// MUT-1115: `usageConsent: {}` is a person who never answered, so Home asks (the FakeApi's default is an earlier no).
// MUT-1226: `moments`, on in production, hands the choice to the arbiter (GET /v1/me/moments/next).
const seed = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, usageConsent: {}, moments: true });

async function openPortal(page: Page, api: FakeApi, path = `/p/${OFFICE_A}/payments`) {
  // As an ordinary browser, so a silence can't be posthog-js's bot filter
  await actAsPerson(page);
  await api.open(page, path);
  if (path.endsWith('/payments')) await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
}

async function nextEvent(analytics: AnalyticsSpy, name: string): Promise<SentEvent> {
  await expect.poll(() => analytics.events().some((e) => e.event === name), { timeout: 15_000 }).toBe(true);
  return analytics.events().find((e) => e.event === name)!;
}

/** The ask is Home's (MUT-1115): answer Share there. */
async function turnOnFromPrompt(page: Page, analytics: AnalyticsSpy) {
  await page.getByRole('complementary', { name: PROMPT }).getByRole('button', { name: SHARE, exact: true }).click();
  await nextEvent(analytics, 'analytics_opted_in');
}

/** Sharing on through the ask on Home, then on to Payments, as the specs that count saves need. */
async function openPortalSharing(page: Page, api: FakeApi, analytics: AnalyticsSpy) {
  await openPortal(page, api, `/p/${OFFICE_A}`);
  await turnOnFromPrompt(page, analytics);
  await page.goto(`/p/${OFFICE_A}/payments`);
  await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
  // The opening of this page is counted before a spec samples the request count
  await nextEvent(analytics, 'portal_opened');
}

const posthogKeys = (page: Page) =>
  page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) => /ph_|posthog/i.test(key)));

test('the portal asks on Home and sends nothing before an answer', { tag: '@portal.usage-analytics.prompt-silent-until-chosen' }, async ({ page, step, analytics }) => {
  await step('Sign in and open Payments: no ask on a page that is not Home', async () => {
    await openPortal(page, seed());
    await expect(page.getByRole('complementary', { name: PROMPT })).toHaveCount(0);
  });

  await step('Open Home: the drawer asks, with the lists and two buttons of the same weight', async () => {
    await page.goto(`/p/${OFFICE_A}`);
    const prompt = page.getByRole('complementary', { name: PROMPT });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole('list', { name: 'Included', exact: true }).getByRole('listitem')).toHaveCount(4);
    await expect(prompt.getByRole('list', { name: 'Never included', exact: true }).getByRole('listitem')).toHaveCount(4);
    const on = prompt.getByRole('button', { name: SHARE, exact: true });
    const off = prompt.getByRole('button', { name: "Don't share" });
    await expect(on).toBeVisible();
    expect(await on.getAttribute('class')).toBe(await off.getAttribute('class'));
  });

  await step('Wait a few seconds without answering: not a single request goes to PostHog', async () => {
    await page.waitForTimeout(3_000);
    expect(analytics.requestCount()).toBe(0);
  });
});

test('declining sends nothing and is not asked again; an answer from the phone is not asked either', { tag: '@portal.usage-analytics.decline-final' }, async ({ page, step, analytics }) => {
  const api = seed();

  await step("Open Home and press Don't share", async () => {
    await openPortal(page, api, `/p/${OFFICE_A}`);
    await page.getByRole('complementary', { name: PROMPT }).getByRole('button', { name: "Don't share" }).click();
    await expect(page.getByRole('complementary', { name: PROMPT })).toHaveCount(0);
  });

  await step('Reload: the ask stays away and nothing is sent', async () => {
    await page.reload();
    // MUT-1577: the island is the Settings link; the page has loaded once it shows
    await expect(page.getByRole('link', { name: /^Settings/ })).toBeVisible();
    await page.waitForTimeout(2_000);
    await expect(page.getByRole('complementary', { name: PROMPT })).toHaveCount(0);
    expect(analytics.requestCount()).toBe(0);
  });

  await step('A person who answered yes on the phone is not asked, and the portal counts as opened', async () => {
    await openPortal(page, new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, usageConsent: { version: 2, choice: 'yes', source: 'prompt' } }), `/p/${OFFICE_A}`);
    await nextEvent(analytics, 'portal_opened');
    await expect(page.getByRole('complementary', { name: PROMPT })).toHaveCount(0);
  });
});

test('the ask is reachable by keyboard alone', { tag: '@portal.usage-analytics.keyboard' }, async ({ page, step, analytics }) => {
  await step('Open Home: focus lands on the ask title', async () => {
    await openPortal(page, seed(), `/p/${OFFICE_A}`);
    await expect(page.getByRole('heading', { name: PROMPT })).toBeFocused();
  });

  await step('Escape leaves it open; Tab reaches Share, then Don\'t share; Enter on Share answers', async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('complementary', { name: PROMPT })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: SHARE, exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: "Don't share" })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await nextEvent(analytics, 'analytics_opted_in');
    await expect(page.getByRole('complementary', { name: PROMPT })).toHaveCount(0);
  });
});

test('turning sharing on counts it, then each opening, with no address and no cookie', { tag: '@portal.usage-analytics.opt-in-counts' }, async ({ page, step, analytics, context }) => {
  await step('Sign in and press "Share usage counts" in the notice', async () => {
    await openPortalSharing(page, seed(), analytics);
    await expect(page.getByRole('complementary', { name: PROMPT })).toHaveCount(0);
  });

  await step('analytics_opted_in says it came from the prompt, stamped by the contract guard', async () => {
    const optedIn = await nextEvent(analytics, 'analytics_opted_in');
    expect(optedIn.properties).toMatchObject({ prompt: 'first_run', surface: 'portal', locale: 'en', $geoip_disable: true });
  });

  await step('Reload the page: portal_opened is sent', async () => {
    await page.reload();
    await nextEvent(analytics, 'portal_opened');
  });

  await step('No event carries an address, a profile ID or a person; nothing in a cookie; only event posts', async () => {
    for (const event of analytics.events()) {
      for (const key of ['$current_url', '$pathname', '$host', '$referrer', '$referring_domain', '$set', '$set_once']) expect(event.properties).not.toHaveProperty(key);
      expect(JSON.stringify(event)).not.toContain(OFFICE_A);
    }
    expect((await context.cookies()).filter((c) => /ph_|posthog/i.test(c.name))).toEqual([]);
    for (const path of analytics.requestPaths()) expect(path).toMatch(EVENT_PATH);
  });
});

test('with sharing on, a saved income is counted by currency and paid, nothing more', { tag: '@portal.usage-analytics.save-income-counts' }, async ({ page, step, analytics }) => {
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Turn sharing on', async () => {
    await openPortalSharing(page, seed(), analytics);
  });

  await step('Add a received income of 1,200 for Client 1', async () => {
    await page.locator('[data-income-add]').click();
    await drawer.getByLabel('Amount').fill('1,200');
    const client = drawer.getByLabel('Client (optional)');
    await client.fill('Client 1');
    await drawer.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('income_recorded carries the currency and paid, and not the amount or the client', async () => {
    const income = await nextEvent(analytics, 'income_recorded');
    expect(income.properties).toMatchObject({ currency: 'ILS', paid: true, surface: 'portal' });
    expect(JSON.stringify(income)).not.toMatch(/1200|1,200|Client 1/);
  });
});

test('turning sharing off sends one last note, then nothing, and forgets the ID', { tag: '@portal.usage-analytics.opt-out-last-note' }, async ({ page, step, analytics }) => {
  await step('Turn sharing on', async () => {
    await openPortalSharing(page, seed(), analytics);
  });

  await step('Open Settings › Privacy & data and turn off "Share usage counts"', async () => {
    await openYou(page, 'privacy');
    const toggle = page.getByRole('switch', { name: TURN_ON });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  await step('One analytics_opted_out was sent', async () => {
    await nextEvent(analytics, 'analytics_opted_out');
    expect(analytics.events().filter((e) => e.event === 'analytics_opted_out')).toHaveLength(1);
  });

  await step('Reload: nothing more is sent, the notice stays away, and no PostHog key is left', async () => {
    const before = analytics.requestCount();
    await page.reload();
    // MUT-425: the switch is on You › App, so the reload is of that page
    await expect(page.getByRole('switch', { name: TURN_ON })).toHaveAttribute('aria-checked', 'false');
    await page.waitForTimeout(2_000);
    expect(analytics.requestCount()).toBe(before);
    await expect(page.getByRole('complementary', { name: PROMPT })).toHaveCount(0);
    expect(await posthogKeys(page)).toEqual([]);
  });
});

test('signing out sends nothing, drops the ID and keeps an accepted choice for the next sign-in (MUT-778)', { tag: '@portal.usage-analytics.sign-out-resets' }, async ({ page, step, analytics }) => {
  await step('Turn sharing on', async () => {
    await openPortalSharing(page, seed(), analytics);
  });

  let before = 0;
  await step('Sign out from Settings: nothing is sent, the ID is gone and the accepted choice stays on the browser', async () => {
    await openYouEnd(page);
    // Opening Settings counts its own usage (MUT-1577); signing out is what must send nothing
    // PostHog batches: that event has to be out before the count, or its own request lands after the sign-out.
    await expect.poll(() => analytics.events().map((e) => e.event)).toContain('settings_opened');
    before = analytics.requestCount();
    await signOutRow(page).click();
    await expect(page).toHaveURL(LANDING_HOME.en);
    await page.waitForTimeout(1_000);
    expect(analytics.requestCount()).toBe(before);
    // Back on the portal's own origin, to read what the browser kept
    await page.goto('/sign-in');
    expect(await posthogKeys(page)).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('mutaba3a-portal-usage'))).toContain('"choice":"on"');
  });

  await step('Sign in again: the notice does not ask, and the portal is counted as opened', async () => {
    await page.getByLabel('Email').fill('nour@office.ps');
    await page.getByLabel('Password', { exact: true }).fill('qa-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('complementary', { name: PROMPT })).toHaveCount(0);
    await expect.poll(() => analytics.requestCount()).toBeGreaterThan(before);
  });
});

test('turning sharing off in one tab silences another open tab', { tag: '@portal.usage-analytics.other-tab-silenced' }, async ({ page, step, analytics, context }) => {
  const api = seed();
  const other = await context.newPage();
  const drawer = other.getByRole('dialog', { name: 'New income' });

  await step('Turn sharing on, then open Payments in a second tab', async () => {
    await openPortalSharing(page, api, analytics);
    await openPortal(other, api);
    // One count for each opening of the portal: this tab's (counted by openPortalSharing) and the second tab's
    await expect.poll(() => analytics.events().filter((e) => e.event === 'portal_opened').length).toBe(2);
  });

  await step('In the first tab, turn off "Share usage counts" in Settings › Privacy & data', async () => {
    await openYou(page, 'privacy');
    await page.getByRole('switch', { name: TURN_ON }).click();
    await nextEvent(analytics, 'analytics_opted_out');
  });

  await step('In the second tab, add a received income: nothing is sent and no PostHog key comes back', async () => {
    const before = analytics.requestCount();
    await other.locator('[data-income-add]').click();
    await drawer.getByLabel('Amount').fill('300');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    await other.waitForTimeout(2_000);
    expect(analytics.requestCount()).toBe(before);
    expect(await posthogKeys(other)).toEqual([]);
  });

  await step("The second tab's switch reads off too", async () => {
    await openYou(other, 'privacy');
    await expect(other.getByRole('switch', { name: TURN_ON })).toHaveAttribute('aria-checked', 'false');
  });
});

/** MUT-758 (ADR-298): GET /v1/billing answered as a pilot tester's (an operator grant with a cohort, Business usage). */
function pilotBilling(endsAt: string, cohort = 'qa-secret-cohort') {
  const plan = (name: string, ils: number, usd: number, limits: [number, number, number, number]) => ({
    plan: name,
    expectedMonthly: { ILS: ils, USD: usd },
    limits: { businesses: limits[0], partners: limits[1], documentsPerMonth: limits[2], scansPerMonth: limits[3] },
  });
  return {
    configured: false,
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
        { meter: 'documents', used: 230, limit: 250, level: 'nudge' },
        { meter: 'scans', used: 12, limit: 500, level: 'ok' },
      ],
      businesses: { used: 1, limit: 3 },
      partners: { limit: 2 },
    },
    pilot: {
      cohort,
      startedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      endsAt,
      welcomeSeenAt: new Date().toISOString(),
      firstScanAt: null,
      firstInvoiceAt: null,
      watchConsentAt: null,
      pricesExpected: true,
      plans: [plan('solo', 3900, 1200, [1, 0, 50, 100]), plan('business', 8900, 2700, [3, 2, 250, 500]), plan('firm', 24900, 7500, [6, 2, 1000, 2000])],
    },
    pilotEnded: null,
  };
}

test('with sharing on, a pilot tester’s Billing counts the pilot events with the cohort’s contract value, never its slug', { tag: '@portal.usage-analytics.pilot-events' }, async ({ page, step, analytics }) => {
  await step('Turn sharing on as a pilot tester in an unlisted cohort with documents at 92% of Business’s limit, and open Billing', async () => {
    await openPortalSharing(page, seed(), analytics);
    const endsAt = new Date(Date.now() + 30.5 * 86_400_000).toISOString();
    await page.route('**/v1/billing', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pilotBilling(endsAt)) }));
    await page.goto(`/p/${OFFICE_A}/payments?billing=true`);
    await expect(page.getByRole('dialog', { name: 'Billing' }).getByTestId('pilot-plans')).toBeVisible();
    // MUT-1663 (contract 2.93.0): an unlisted cohort is sent as `other`.
    expect((await nextEvent(analytics, 'pilot_billing_opened')).properties).toMatchObject({ days_left: 30, cohort: 'other' });
    expect((await nextEvent(analytics, 'pilot_plans_viewed')).properties).toMatchObject({ cohort: 'other' });
    expect((await nextEvent(analytics, 'pilot_usage_near_cap')).properties).toMatchObject({ limit: 'documents', cohort: 'other' });
    const pilotEvents = analytics.events().filter((e) => e.event.startsWith('pilot_'));
    expect(pilotEvents.map((e) => e.event).sort()).toEqual(['pilot_billing_opened', 'pilot_plans_viewed', 'pilot_usage_near_cap']);
    expect(JSON.stringify(pilotEvents)).not.toContain('qa-secret-cohort');
  });

  await step('Press Write to us', async () => {
    const link = page.getByRole('link', { name: 'Write to us' });
    await link.evaluate((a) => a.addEventListener('click', (e) => e.preventDefault()));
    await link.click();
    expect((await nextEvent(analytics, 'pilot_contact_tapped')).properties).toMatchObject({ cohort: 'other' });
  });

  await step('Open Billing again as a tester in the Dec-2026 cohort', async () => {
    const endsAt = new Date(Date.now() + 30.5 * 86_400_000).toISOString();
    await page.unroute('**/v1/billing');
    await page.route('**/v1/billing', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pilotBilling(endsAt, 'dec-2026')) }));
    await page.goto(`/p/${OFFICE_A}/payments?billing=true`);
    await expect(page.getByRole('dialog', { name: 'Billing' }).getByTestId('pilot-plans')).toBeVisible();
    // nextEvent finds the first one sent (step 1's `other`); this opening is the second
    const opened = () => analytics.events().filter((e) => e.event === 'pilot_billing_opened');
    await expect.poll(() => opened().length, { timeout: 15_000 }).toBe(2);
    expect(opened()[1]!.properties).toMatchObject({ cohort: 'dec_2026' });
    expect(JSON.stringify(analytics.events().filter((e) => e.event.startsWith('pilot_')))).not.toContain('dec-2026');
  });
});

