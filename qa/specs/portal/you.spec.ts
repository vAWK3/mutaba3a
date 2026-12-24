import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, office, signedOutServer } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { openYou, openYouEnd, youRow, openProfileSheet } from '../../support/you';
import { ClientBooksApi } from '../../support/clientBooksApi';
import { actAsPerson } from '../../support/posthog';

/**
 * The You page (MUT-425, epic MUT-423): Account · Notifications · App · Help, the person's own page (MUT-1389: the profiles
 * are the chip’s sheet). Each row opens today's drawer by its URL key; switching profile is shell.switch-profile.
 */

const DAY = 24 * 60 * 60 * 1000;
const PHONE = { width: 375, height: 812 };

test('every row on the You page opens its drawer over the page, and Back closes it', { tag: '@portal.you.drawers' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(OFFICE_B, 'Nour Accounting')] });

  await step('From Payments, open You › Account from the avatar', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await openYou(page, 'account');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/settings/security\\?from=owed$`));
    await expect(page.getByTestId('settings')).toBeVisible();
  });

  // MUT-1577: each row sits in its Settings group: Billing in Plan, Your data in Privacy & data, Change password in Sign-in & security.
  for (const [group, row, key, dialog] of [
    ['plan', 'Billing', 'billing', 'Billing'],
    ['privacy', 'Your data', 'yourData', 'Your data'],
    ['security', 'Change password', 'changePassword', 'Change password'],
  ] as const) {
    await step(`${row} opens its drawer on the ${group} group, and Back closes it`, async () => {
      await page.locator(`nav.hp-settings-list a[href*="/settings/${group}"]`).click();
      await youRow(page, row).click();
      await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/settings/${group}\\?from=owed&${key}=true`));
      await page.goBack();
      await expect(page.getByRole('dialog', { name: dialog })).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`/settings/${group}\\?from=owed$`));
    });
  }

  await step('On a profile page, the chip’s sheet opens New profile the same way', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    for (const [row, key, dialog] of [
      ['+ New profile', 'newProfile', 'New profile'],
    ] as const) {
      await openProfileSheet(page);
      await page.getByRole('dialog', { name: 'Profiles' }).getByRole('button', { name: row }).click();
      await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed\\?view=received&${key}=true`));
      await page.goBack();
      await expect(page.getByRole('dialog', { name: dialog })).toHaveCount(0);
    }
  });
});

test('signed out on this device, the You page shows only what needs no account', { tag: '@portal.you.signed-out' }, async ({ page, step }) => {
  await signedOutServer(page);
  const main = page.getByRole('main');
  const rows = main.locator('.hp-settings-pane .hp-you-row');

  await step('Open the portal with nobody signed in', async () => {
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
  });

  await step('Open Settings: Language, Sign in, Privacy & data, About and Help, and nothing that needs an account', async () => {
    await page.locator('.hp-island').click();
    const list = page.locator('nav.hp-settings-list');
    await expect(list).toBeVisible();
    await expect(list.getByText('Sign in', { exact: true })).toBeVisible();
    await expect(list.getByRole('link')).toHaveText([/^Privacy & data/, /^About MTB3A/, /^Help/]);
    // ADR-354: Arabic, Hebrew and English
    await expect(list.getByRole('radio')).toHaveText(['العربية', 'עברית', 'English']);
    await expect(main.getByRole('switch')).toHaveCount(0);
  });

  await step('Privacy & data holds Your data; About holds What is MTB3A? and the terms', async () => {
    await expect(rows.filter({ hasText: /^Your data/ })).toBeVisible();
    await page.locator('nav.hp-settings-list a[href*="/settings/about"]').click();
    await expect(rows.filter({ hasText: 'What is MTB3A?' })).toBeVisible();
    await expect(rows.filter({ hasText: 'Terms of service' })).toBeVisible();
  });

  await step('The profile chip’s sheet: no Hosted chip, no note about the local app, and nothing that needs an account', async () => {
    await page.goto('/');
    await openProfileSheet(page);
    const sheet = page.getByRole('dialog', { name: 'Profiles' });
    await expect(sheet.getByText('Hosted', { exact: true })).toHaveCount(0);
    await expect(sheet.getByText(/Billing|Change password|Sign out|Malafat|iPhone|Android|Share usage counts/)).toHaveCount(0);
  });
});

test('on a 375px phone in Arabic, each part of the You page and the top bar fit without sideways scroll', { tag: '@portal.you.phone-rtl' }, async ({ page, step }) => {
  await page.setViewportSize(PHONE);
  const long = office(OFFICE_A, 'مكتب الحداد والشركاء للمحاماة والاستشارات القانونية');
  const api = new FakeApi({ profiles: [long, office(OFFICE_B, 'Nour Accounting')] });
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  await step('Open Payments on a profile with a long Arabic name: the bottom pill and the island fit', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const bar = page.locator('.hp-chrome-bar');
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await noSidewaysScroll()).toBe(true);
  });

  await step('The profile chip and its sheet: right to left, the bar fits, no sideways scroll', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`, 'ar');
    await openProfileSheet(page);
    expect(await noSidewaysScroll()).toBe(true);
    await attachScreenshot(page, 'portal-profile-sheet-ar-375');
    await page.keyboard.press('Escape');
  });

  for (const part of ['account', 'app', 'help'] as const) {
    await step(`You › ${part}: right to left, no sideways scroll`, async () => {
      await openYou(page, part);
      expect(await noSidewaysScroll()).toBe(true);
      await attachScreenshot(page, `portal-you-${part}-ar-375`);
    });
  }
});

test('a locked profile still opens the You page under the locked banner, and Billing is a press away', { tag: '@portal.you.locked' }, async ({ page, step }) => {
  const billing = { state: 'LOCKED', source: 'TRIAL', tier: 'SOLO', until: null } as const;
  const overview = {
    configured: true,
    subscription: null,
    canManage: false,
    trial: { startedAt: new Date(Date.now() - 31 * DAY).toISOString(), endsAt: new Date(Date.now() - 17 * DAY).toISOString(), lockAt: new Date(Date.now() - DAY).toISOString() },
    catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL', 'JO'] },
    coveredProfileIds: [OFFICE_A],
  };
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing }], billingStanding: 'locked', billing: overview });

  await step('Open the locked profile: one page, Subscribe or download your records', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await expect(page.getByRole('heading', { name: 'Subscribe or download your records' })).toBeVisible();
  });

  await step('Open You › Account from the avatar: the page shows, under the locked banner', async () => {
    await openYou(page, 'plan');
    await expect(page.getByRole('region', { name: 'Your plan' })).toContainText('Subscribe or download your records');
    await expect(youRow(page, 'Billing')).toContainText('Locked');
  });

  await step('Billing opens the Billing drawer', async () => {
    await youRow(page, 'Billing').click();
    await expect(page).toHaveURL(/billing=true/);
    await expect(page.getByRole('dialog', { name: 'Billing' })).toBeVisible();
  });
});

test('Sign out and Close my account are one screen deeper than Settings, and Back returns to Settings', { tag: '@portal.you.account-end' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });

  await step('Open Settings from Payments: one row leads to Sign out or close account, and neither action is on the list itself', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await openYou(page, 'app');
    await expect(page.getByRole('link', { name: /^Sign out or close account/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Sign out/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Close my account/ })).toHaveCount(0);
  });

  await step('Press the row: the second screen has Sign out and Close my account, and the second screen replaces the group', async () => {
    await openYouEnd(page);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/settings/end\\?from=owed$`));
    await expect(youRow(page, 'Sign out')).toBeVisible();
    await expect(youRow(page, 'Close my account')).toBeVisible();
  });

  await step('Close my account opens its drawer over the second screen, and Back closes it', async () => {
    await youRow(page, 'Close my account').click();
    await expect(page.getByRole('dialog', { name: 'Close my account' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/settings\/end/);
  });

  await step('Back again returns to Settings', async () => {
    await page.goBack();
    await expect(page.getByRole('link', { name: /^Sign out or close account/ })).toBeVisible();
  });
});

test('on a 375px phone in Arabic the Sign out or close account screen reads right to left and fits', { tag: '@portal.you.account-end-arabic' }, async ({ page, step }) => {
  await page.setViewportSize(PHONE);
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });

  await step('Open the second screen in Arabic: the link, then Sign out and Close my account', async () => {
    await api.open(page, `/p/${OFFICE_A}/settings`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByRole('link', { name: /^الخروج أو إغلاق الحساب/ }).click();
    await expect(page).toHaveURL(/\/settings\/end/);
    await expect(page.getByRole('button', { name: /^تسجيل الخروج/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^إغلاق حسابي/ })).toBeVisible();
  });

  await step('The screen fits: no sideways scroll', async () => {
    await expectNoHorizontalOverflow(page, 'Sign out or close account, Arabic, 375');
    await attachScreenshot(page, 'portal-you-end-ar-375');
  });
});

test('each profile shows its invoicing logo in the profile chip’s sheet, and the Hosted chip is gone', { tag: '@portal.you.profile-logos' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [{ ...office(OFFICE_A, 'Nour Studio'), hasLogo: true }, office(OFFICE_B, 'Nour Accounting')],
    invoicing: 'ready',
  });
  const logo = (name: string) => page.locator('.hp-you-box button', { hasText: name }).locator('img.hp-profile-logo');

  await step('Open the profile chip’s sheet: the studio has its logo, the other profile has none', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
    await expect(logo('Nour Studio')).toHaveCount(1);
    await expect(logo('Nour Studio')).toHaveAttribute('src', /^data:image\/png/);
    await expect(logo('Nour Accounting')).toHaveCount(0);
    const asked = api.calls('GET', /^\/v1\/issuer\/logo$/);
    expect(asked.length).toBeGreaterThan(0);
    // only the profile that has a logo is asked for one
    expect(asked.every((call) => call.headers['x-mutaba3a-profile'] === OFFICE_A)).toBe(true);
  });

  await step('The Hosted chip is gone from every profile row', async () => {
    await expect(page.getByRole('dialog', { name: 'Profiles' }).getByText('Hosted', { exact: true })).toHaveCount(0);
  });

});

test('Get started is a row of Settings only while the person has steps; without them its address goes to Settings', { tag: '@portal.you.get-started-tab' }, async ({ page, step }) => {
  const list = page.locator('nav.hp-settings-list');
  const started = list.getByRole('link', { name: /^Get started/ });

  await step('With steps: Get started is the row after Language, and it opens the hub', async () => {
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], getStarted: { steps: ['scan', 'claude'], done: ['scan'] } });
    await api.open(page, `/p/${OFFICE_A}/settings`);
    await expect(started).toBeVisible();
    await started.click();
    await expect(page).toHaveURL(/\/settings\/get-started/);
    await expect(page.locator('.hp-settings-pane .hp-you-row')).toHaveCount(2);
  });

  await step('With no steps: no Get started row, and /settings/get-started leaves the address', async () => {
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], getStarted: { steps: [] } });
    await api.open(page, `/p/${OFFICE_A}/settings/get-started`);
    await expect(list).toBeVisible();
    await expect(page).not.toHaveURL(/get-started/);
    await expect(started).toHaveCount(0);
  });

  await step('On a server without Get started: the same list without the row', async () => {
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });
    await api.open(page, `/p/${OFFICE_A}/settings`);
    await expect(list).toBeVisible();
    await expect(started).toHaveCount(0);
  });
});

test('The person\'s own phone number is set from You › Account', { tag: '@portal.you.phone' }, async ({ page, step }) => {
  const api = new ClientBooksApi();

  await step('Open You › Account and the Phone row', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/account`);
    await page.getByRole('button', { name: /^Phone/ }).click();
    await expect(page.getByRole('dialog', { name: 'Phone' })).toBeVisible();
  });

  await step('Save a number', async () => {
    const drawer = page.getByRole('dialog', { name: 'Phone' });
    await drawer.getByLabel('Phone number').fill('+972 50 123 4567');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog', { name: 'Phone' })).toHaveCount(0);
    expect(api.calls('PUT', '/v1/me/phone')[0]?.body).toEqual({ phone: '+972 50 123 4567' });
    await expect(page.getByRole('button', { name: /^Phone/ })).toContainText('+972 50 123 4567');
  });
});

test('You › Notifications: the Email group switches each mail category, and a category turned off reads Unsubscribed', { tag: '@portal.you.notifications-email' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], mailPrefs: { periodNotices: false } });

  await step('Open You › Notifications: the Email group lists Accountant notices, Periods and the Monthly summary email; Periods reads Unsubscribed', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/account`);
    await openYou(page, 'notifications');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/settings/notifications`));
    await expect(page.getByRole('heading', { name: 'Email' })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Accountant notices' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('switch', { name: /^Periods/ })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('main').getByText('Unsubscribed')).toBeVisible();
    await expect(page.getByRole('switch', { name: /Monthly summary email/ })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Turn Accountant notices off and Periods back on: each sends its own change and keeps after a reload', async () => {
    await page.getByRole('switch', { name: 'Accountant notices' }).click();
    await expect(page.getByRole('switch', { name: /^Accountant notices/ })).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('switch', { name: /^Periods/ }).click();
    await expect(page.getByRole('switch', { name: /^Periods/ })).toHaveAttribute('aria-checked', 'true');
    expect(api.calls('PUT', /^\/v1\/me\/mail-prefs$/).map((c) => c.body)).toEqual([
      { category: 'accountantNotices', on: false },
      { category: 'periodNotices', on: true },
    ]);
    await page.reload();
    await expect(page.getByRole('switch', { name: /^Accountant notices/ })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('switch', { name: /^Periods/ })).toHaveAttribute('aria-checked', 'true');
  });

  await step('At 375 px there is no horizontal scroll', async () => {
    await page.setViewportSize(PHONE);
    await expectNoHorizontalOverflow(page);
  });
});

test('You › Notifications: the Email group ends with Product news, which switches off and on, and its mail-off link turns the category off', { tag: '@portal.you.notifications-product-news' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], mailPrefs: {} });

  await step('Open You › Notifications: the Email group has a Product news row, Once a month, on', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/account`);
    await openYou(page, 'notifications');
    const row = page.getByRole('switch', { name: /^Product news/ });
    await expect(row).toHaveAttribute('aria-checked', 'true');
    await expect(row).toContainText('Once a month');
  });

  await step('Turn Product news off, then on again: each sends its own change and the state keeps after a reload', async () => {
    await page.getByRole('switch', { name: /^Product news/ }).click();
    await expect(page.getByRole('switch', { name: /^Product news/ })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('main').getByText('Unsubscribed')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('switch', { name: /^Product news/ })).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('switch', { name: /^Product news/ }).click();
    await expect(page.getByRole('switch', { name: /^Product news/ })).toHaveAttribute('aria-checked', 'true');
    expect(api.calls('PUT', /^\/v1\/me\/mail-prefs$/).map((c) => c.body)).toEqual([
      { category: 'productNews', on: false },
      { category: 'productNews', on: true },
    ]);
  });

  await step('Open /mail-off?mail=product-news: it asks first, then says Turned off: Product news', async () => {
    await api.open(page, '/mail-off?mail=product-news#good.token');
    await expect(page.getByRole('heading', { name: 'Turn off “Product news”?' })).toBeVisible();
    expect(api.calls('POST', /^\/v1\/mail-preferences\/category$/)).toHaveLength(0);
    await page.getByRole('button', { name: 'Turn it off' }).click();
    await expect(page.getByRole('heading', { name: 'Turned off: Product news' })).toBeVisible();
    expect(api.last('POST', /^\/v1\/mail-preferences\/category$/)?.body).toEqual({ token: 'good.token', category: 'productNews', on: false });
  });
});

test('A reminder mail’s mail-off page asks first, turns that category off, and confirms it', { tag: '@portal.you.mail-off-category' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], mailPrefs: {} });

  await step('Open /mail-off?mail=period-notices: it asks, and nothing is sent yet', async () => {
    await api.open(page, '/mail-off?mail=period-notices#good.token');
    await expect(page.getByRole('heading', { name: 'Turn off “Periods”?' })).toBeVisible();
    expect(api.calls('POST', /^\/v1\/mail-preferences\/category$/)).toHaveLength(0);
  });

  await step('Press Turn it off: it says Turned off: Periods and offers Turn it back on', async () => {
    await page.getByRole('button', { name: 'Turn it off' }).click();
    await expect(page.getByRole('heading', { name: 'Turned off: Periods' })).toBeVisible();
    expect(api.last('POST', /^\/v1\/mail-preferences\/category$/)?.body).toEqual({ token: 'good.token', category: 'periodNotices', on: false });
    await page.getByRole('button', { name: 'Turn it back on' }).click();
    await expect(page.getByRole('heading', { name: 'Turned on: Periods' })).toBeVisible();
  });

  await step('A link that no longer works points at Settings › Notifications', async () => {
    await api.open(page, '/mail-off?mail=accountant-notices#dead.token');
    await page.getByRole('button', { name: 'Turn it off' }).click();
    await expect(page.getByRole('main').getByText(/Settings › Notifications/)).toBeVisible();
  });
});

test('You › Notifications: the Daily check-in group has the email switch, the time, the days and the phones (MUT-1004)', { tag: '@portal.you.notifications-checkin' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], mailPrefs: {}, dailyCheckin: { phones: 1 } });

  await step('Open You › Notifications: the group reads By email off, 19:30, Sun – Thu, and On for 1 phone', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/notifications`);
    const group = page.getByRole('region', { name: 'Daily check-in' });
    await expect(group).toBeVisible();
    await expect(group.getByRole('switch', { name: 'By email' })).toHaveAttribute('aria-checked', 'false');
    await expect(group.getByRole('combobox', { name: 'Time' })).toHaveValue('19:30');
    await expect(group.getByRole('button', { name: 'Sun' })).toHaveAttribute('aria-pressed', 'true');
    await expect(group.getByRole('button', { name: 'Fri' })).toHaveAttribute('aria-pressed', 'false');
    await expect(group).toContainText('On for 1 phone');
  });

  await step('Turn the email on, move the time and add Friday: each sends its own partial change, kept after a reload', async () => {
    const group = page.getByRole('region', { name: 'Daily check-in' });
    await group.getByRole('switch', { name: 'By email' }).click();
    await expect(group.getByRole('switch', { name: 'By email' })).toHaveAttribute('aria-checked', 'true');
    await group.getByRole('combobox', { name: 'Time' }).selectOption('18:00');
    await group.getByRole('button', { name: 'Fri' }).click();
    await expect(group.getByRole('button', { name: 'Fri' })).toHaveAttribute('aria-pressed', 'true');
    expect(api.calls('PUT', /^\/v1\/me\/reminders\/daily-checkin$/).map((c) => c.body)).toEqual([{ email: true }, { time: '18:00' }, { days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri'] }]);
    await page.reload();
    const again = page.getByRole('region', { name: 'Daily check-in' });
    await expect(again.getByRole('switch', { name: 'By email' })).toHaveAttribute('aria-checked', 'true');
    await expect(again.getByRole('combobox', { name: 'Time' })).toHaveValue('18:00');
  });

  await step('At 375 px there is no horizontal scroll; in Arabic it reads right to left', async () => {
    await page.setViewportSize(PHONE);
    await expectNoHorizontalOverflow(page);
    await api.open(page, `/p/${OFFICE_A}/you/notifications`, 'ar');
    await expect(page.getByRole('region', { name: 'سؤال آخر اليوم' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page);
  });
});


test('You › Notifications: Tips is a four-part level, a level set on the phone shows here, a press saves it, and it keeps after a reload', { tag: '@portal.you.tips-level' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], mailPrefs: {}, reminders: { rhythm: { kind: 'BIMONTHLY', recordsDueDay: 15, setBy: 'OWNER' }, tipsLevel: 'fewer' } });
  const tips = () => page.getByRole('radiogroup', { name: 'Tips' });

  await step('Open You › Notifications with the level already Fewer (set on the phone)', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/account`);
    await openYou(page, 'notifications');
    await expect(tips().getByRole('radio')).toHaveText(['More', 'Normal', 'Fewer', 'Off']);
    await expect(tips().getByRole('radio', { name: 'Fewer' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('switch', { name: 'Tips' })).toHaveCount(0);
  });

  await step('Choose Off: it applies at once and sends only the level', async () => {
    await tips().getByRole('radio', { name: 'Off' }).click();
    await expect(tips().getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
    expect(api.calls('PUT', /^\/v1\/me\/reminders$/).map((c) => c.body)).toEqual([{ tipsLevel: 'off' }]);
  });

  await step('Reload: it is still Off; arrow keys move the choice from there', async () => {
    await page.reload();
    await expect(tips().getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
    await tips().getByRole('radio', { name: 'Off' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(tips().getByRole('radio', { name: 'Fewer' })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Open it at 375 px and in Arabic: the four labels stay readable, no horizontal scroll', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await expectNoHorizontalOverflow(page);
    await api.open(page, `/p/${OFFICE_A}/you/account`, 'ar');
    await openYou(page, 'notifications');
    await expect(page.getByRole('radiogroup', { name: 'نصائح' }).getByRole('radio')).toHaveText(['أكثر', 'عادي', 'أقل', 'إيقاف']);
    await expectNoHorizontalOverflow(page);
  });
});

test('You › Help lists the guides and opens one in its drawer, with no Ask until the server offers support', { tag: '@portal.you.help-tab' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });

  await step('Open Settings from the island: Sign-in & security is the open group, and there is no Profiles row', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('.hp-island').click();
    const rows = page.locator('nav.hp-settings-list').getByRole('link');
    await expect(rows.filter({ hasText: /^Sign-in & security/ })).toHaveAttribute('aria-current', 'page');
    await expect(rows.filter({ hasText: 'Profiles' })).toHaveCount(0);
  });

  await step('Open the Help tab: the guides, and nothing to ask while support is off', async () => {
    await openYou(page, 'help');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/settings/help`));
    await expect(page.getByRole('main').getByRole('group', { name: 'Guides' }).or(page.getByRole('main').getByRole('region', { name: 'Guides' }))).toBeVisible();
    await expect(page.locator('.hp-settings-pane .hp-you-row')).not.toHaveCount(0);
    await expect(page.getByRole('main').getByText(/Ask for help|Your questions/)).toHaveCount(0);
  });

  await step('Press a guide: it opens in its drawer, and Back closes it', async () => {
    await page.locator('.hp-settings-pane .hp-you-row').first().click();
    await expect(page).toHaveURL(/guide=/);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

/** MUT-1173: the owner's Download a period on the profile's Accountant section (the Documents zip). */
const OWNER_PATH = `/p/${OFFICE_B}/profiles/${OFFICE_B}/accountant`;
const periodSection = (page: import('@playwright/test').Page) => page.locator('section', { has: page.getByRole('heading', { name: 'Download a period' }) }).last();

test("the owner's Documents zip of a period that streams is counted and saved at once", { tag: '@portal.you.download-documents' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Personal'), office(OFFICE_B, 'Studio')], accountants: { [OFFICE_B]: [] }, periodDownloads: true });
  const section = periodSection(page);

  await step('Open Download a period: Excel report and Documents (zip), no receipts zip', async () => {
    await actAsPerson(page);
    await api.open(page, OWNER_PATH);
    await expect(section).toBeVisible();
    await expect(section.getByRole('button', { name: 'Documents (zip)' })).toBeVisible();
    await expect(section.getByRole('button', { name: 'Receipts (zip)' })).toHaveCount(0);
  });

  await step('Press Documents (zip), then Download', async () => {
    await section.getByRole('button', { name: 'Documents (zip)' }).click();
    await expect(section.getByRole('status')).toContainText('29 receipts · 0 issued documents · about 12.3 MB');
    expect(api.last('GET', /\/v1\/period-downloads\/ticket$/)?.query.get('type')).toBe('documents');
    const download = page.waitForEvent('download');
    await section.getByRole('button', { name: 'Download', exact: true }).click();
    expect((await download).suggestedFilename()).toBe('mtb3a-documents.zip');
    expect(api.last('POST', /\/v1\/period-downloads\/stream$/)?.body).toMatchObject({ ticket: expect.stringMatching(/^qa-ticket-documents/) });
    expect(api.calls('POST', '/v1/period-downloads/documents-job')).toHaveLength(0);
  });
});

test('a Documents zip too large to stream is prepared in the background, resumes after a reload and downloads from a fresh link', { tag: '@portal.you.download-documents-background' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Personal'), office(OFFICE_B, 'Studio')], accountants: { [OFFICE_B]: [] }, periodDownloads: true, documentsBackground: { polls: 4 } });
  // The stored zip. Routed after api.open's own storage route, so this one answers (the latest route wins).
  const storedZip = async () => {
    await page.context().route('**/documents/**', (route) => route.fulfill({ status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="documents.zip"', 'Access-Control-Allow-Origin': '*' }, body: 'PK qa' }));
  };
  const section = periodSection(page);

  await step('Press Documents (zip), then Download: the job starts and the row shows Preparing with the count', async () => {
    await api.open(page, OWNER_PATH, 'en', { beforeGoto: storedZip });
    await section.getByRole('button', { name: 'Documents (zip)' }).click();
    await expect(section.getByText(/about 12\.3 MB/)).toBeVisible();
    await section.getByRole('button', { name: 'Download', exact: true }).click();
    await expect(section.getByText(/\d+ of 480/)).toBeVisible({ timeout: 15_000 });
    expect(api.calls('POST', '/v1/period-downloads/documents-job')).toHaveLength(1);
    expect(api.calls('POST', '/v1/period-downloads/stream')).toHaveLength(0);
  });

  await step('Reload while it prepares: the job is found again', async () => {
    await page.reload();
    await expect(section.getByText(/\d+ of 480/)).toBeVisible({ timeout: 15_000 });
    expect(api.calls('POST', '/v1/period-downloads/documents-job')).toHaveLength(1);
  });

  await step('When it says Ready, Download saves the zip', async () => {
    const download = page.waitForEvent('download');
    await section.getByTestId('documents-job-ready').getByRole('button', { name: 'Download' }).click({ timeout: 60_000 });
    expect((await download).suggestedFilename()).toBe('documents.zip');
  });
});
