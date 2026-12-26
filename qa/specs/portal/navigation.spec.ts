import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, malafatFirm, office, type StubProfile } from '../../support/portal';
import { FakeApi, currencyBlock, currentVerdict } from '../../support/portalApi';

/**
 * The portal's navigation with `portal_nav` on (MUT-2540, MUT-2541, epic MUT-2445, ADR-757): the sidebar, the switcher that
 * only switches, Business, and + with its forms over the page. Every /v1 call is answered by qa/support/portalApi.ts.
 */
const NAV = ['portal_nav', 'review_inbox', 'budget', 'projects_v2', 'expense_events'];

const world = (extra: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio'), office(OFFICE_B, 'Nour Accounting')],
    verdicts: { '*': currentVerdict([{ profileId: OFFICE_A, name: 'Nour Studio', received: '4500.00' }, { profileId: OFFICE_B, name: 'Nour Accounting', received: '1200.00' }]) },
    clients: 2,
    summary: [currencyBlock('ILS', { outstanding: '4500.00', overdue: '1200.00', customers: [] }), currencyBlock('USD', { outstanding: '950.00', overdue: '0.00', customers: [] })],
    extraFeatures: NAV,
    ...extra,
  });
const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections', exact: true });
const place = (page: Page, name: string) => sections(page).getByRole('link', { name, exact: true });

test('the sidebar lists the places in groups and lights the open one; a submitter has Expenses and Waiting for you', { tag: '@portal.navigation.sidebar' }, async ({ page, step }) => {
  await step('Open the portal at Home: the groups, no pill and no ✦', async () => {
    await world().open(page, `/p/${OFFICE_A}`);
    await expect(sections(page).getByRole('heading')).toHaveText(['Money', 'People', 'Plan']);
    await expect(sections(page).getByRole('link').last()).toHaveText('Business');
    await expect(page.getByRole('button', { name: 'Special features' })).toHaveCount(0);
    await attachScreenshot(page, 'portal-navigation-sidebar');
  });
  await step('Open Projects, then Reports: one place is lit at a time', async () => {
    for (const name of ['Projects', 'Reports']) {
      await place(page, name).click();
      await expect(place(page, name)).toHaveAttribute('aria-current', 'page');
      await expect(sections(page).locator('[aria-current="page"]')).toHaveCount(1);
    }
  });
  await step('As a firm submitter the sidebar holds Expenses and Waiting for you', async () => {
    await world({ profiles: [{ ...malafatFirm(), firm: true, role: 'SUBMITTER' }] }).open(page, '/');
    await expect(sections(page).getByRole('link')).toHaveText(['Expenses', 'Waiting for you']);
  });
});

test('on a phone the first places sit in a bar and All places opens the rest', { tag: '@portal.navigation.narrow' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const all = page.getByRole('button', { name: 'All places' });
  await step('Open Income at 375 px: the bar and +', async () => {
    await world().open(page, `/p/${OFFICE_A}/owed`);
    await expect(sections(page).getByRole('link')).toHaveText(['Home', 'Income', 'Expenses']);
    await expect(sections(page).getByRole('button', { name: 'New' })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'The bar, 375');
    await attachScreenshot(page, 'portal-navigation-narrow');
  });
  await step('All places opens; Escape closes it back onto the button', async () => {
    await all.click();
    await expect(page.getByRole('dialog', { name: 'All places' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'All places' })).toHaveCount(0);
    await expect(all).toBeFocused();
  });
  await step('Choose Budget from All places', async () => {
    await all.click();
    await page.getByRole('dialog', { name: 'All places' }).getByRole('link', { name: 'Budget', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/budget`));
    await expect(page.getByRole('dialog', { name: 'All places' })).toHaveCount(0);
  });
});

test('the name only switches business, and the place stays', { tag: '@portal.navigation.switch' }, async ({ page, step }) => {
  await step('Open Events of Nour Studio', async () => {
    await world().open(page, `/p/${OFFICE_A}/events`);
    await expect(place(page, 'Events')).toHaveAttribute('aria-current', 'page');
  });
  await step('The list has no settings and no gear; Nour Accounting opens on its Events', async () => {
    await page.getByRole('button', { name: 'Profile: Nour Studio' }).click();
    const sheet = page.getByRole('dialog', { name: 'Switch' });
    await expect(sheet.getByRole('button', { name: /settings/ })).toHaveCount(0);
    await sheet.getByRole('button', { name: /Nour Accounting/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/events$`));
  });
});

test('Business holds the organization, and Back returns to where the person came from', { tag: '@portal.navigation.business' }, async ({ page, step }) => {
  await step('Open Business and its groups', async () => {
    await world().open(page, `/p/${OFFICE_A}`);
    await place(page, 'Business').click();
    await expect(page.getByRole('heading', { level: 2, name: 'The business' })).toBeVisible();
    await attachScreenshot(page, 'portal-navigation-business');
  });
  await step('Open Business details, then Back: Business', async () => {
    await page.getByTestId('business-page').getByRole('link', { name: /^(Business details|Details)/ }).click();
    await page.getByTestId('profile-page').getByRole('link', { name: /Back/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/business$`));
  });
  await step('Income on USD, Settings, then Back: Income still on USD', async () => {
    await place(page, 'Income').click();
    await page.getByRole('tab', { name: 'USD' }).click();
    await expect(page).toHaveURL(/currency=USD/);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    const settings = page.getByTestId('settings');
    await expect(settings.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await settings.getByRole('link', { name: /Back/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed.*currency=USD`));
  });
});

test('+ opens a form over the page, and Help inside it keeps what was typed', { tag: '@portal.navigation.create' }, async ({ page, step }) => {
  await step('Open Events and press +: things to make, no pages', async () => {
    await world().open(page, `/p/${OFFICE_A}/events`);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'New' });
    await expect(menu.getByRole('menuitem', { name: 'Customer' })).toBeVisible();
    await expect(menu.getByRole('link')).toHaveCount(0);
    await attachScreenshot(page, 'portal-navigation-plus');
  });
  await step('Choose Customer and type a name', async () => {
    await page.getByRole('menuitem', { name: 'Customer' }).click();
    await page.getByRole('dialog').getByRole('textbox').first().fill('Dana Khoury');
  });
  await step('Open Help and close it: the name is still there', async () => {
    await page.getByRole('dialog').getByRole('button', { name: /Help/ }).click();
    await expect(page).toHaveURL(/help=/);
    await page.getByRole('dialog').last().getByRole('button', { name: /Close|Done/ }).first().click();
    await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('Dana Khoury');
  });
  await step('Close the form: Events, as it was', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/events$`));
  });
});

test('on the Reports of every business, + opens its form over the page', { tag: '@portal.navigation.create-anywhere' }, async ({ page, step }) => {
  await step('Open Reports, then All my businesses', async () => {
    await world().open(page, `/p/${OFFICE_A}/reports`);
    await page.getByRole('link', { name: 'All my businesses' }).click();
    await expect(page).toHaveURL(/\/reports\?back=/);
  });
  await step('Press + and choose Expense: the form is over this page', async () => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Expense' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveURL(/^[^?]*\/reports\?/);
  });
  await step('Close it: the same page', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/^[^?]*\/reports\?/);
  });
});

test('You has its own sidebar and + menu, comes first in the switcher and can’t be hidden', { tag: '@portal.navigation.you' }, async ({ page, step }) => {
  const you: StubProfile = { id: OFFICE_B, name: 'Personal', type: 'PERSONAL', owned: true, writerOfRecord: null, personalDefault: true };
  const chip = (name: string) => page.getByRole('button', { name: `Profile: ${name}` });
  const sheet = page.getByRole('dialog', { name: 'Switch' });
  await step('Open Expenses of Nour Studio, on an account that had hidden Personal', async () => {
    const api = world({ profiles: [office(OFFICE_A, 'Nour Studio'), you], clients: 0, extraFeatures: [...NAV, 'cheques'] });
    api.personalHidden = true;
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(place(page, 'Business')).toBeVisible();
  });
  await step('The list reads You, then Businesses, then Add a business', async () => {
    await chip('Nour Studio').click();
    await expect(sheet.locator('[data-profile-row]').first()).toContainText('You');
    await expect(sheet.getByRole('heading', { name: 'Businesses' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Add a business' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Show personal expenses' })).toHaveCount(0);
    await attachScreenshot(page, 'portal-navigation-you-switcher');
  });
  await step('Choose You: its Expenses, in its own sidebar', async () => {
    await sheet.getByRole('button', { name: /^You/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/expenses`));
    await expect(chip('You')).toBeVisible();
    for (const name of ['Business', 'Quotes', 'Cheques', 'Suppliers', 'Unassigned', 'Customers', 'Projects']) await expect(place(page, name)).toHaveCount(0);
    await attachScreenshot(page, 'portal-navigation-you-sidebar');
  });
  await step('Press +: only the person’s own records', async () => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'New' });
    await expect(menu.getByRole('menuitem', { name: 'Expense', exact: true })).toBeVisible();
    for (const name of ['Bill', 'Cheque out', 'Supplier', 'Employee', 'Customer', 'Allocation number']) await expect(menu.getByRole('menuitem', { name, exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });
  await step('From Cheques of Nour Studio, You opens at its Home', async () => {
    await chip('You').click();
    await sheet.getByRole('button', { name: /Nour Studio/ }).click();
    await place(page, 'Cheques').click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/cheques`));
    await chip('Nour Studio').click();
    await sheet.getByRole('button', { name: /^You/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}$`));
  });
});
