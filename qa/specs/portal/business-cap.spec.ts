import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, office, type StubProfile } from '../../support/portal';
import { FakeApi, apiError } from '../../support/portalApi';
import { openProfileSheet, youRow } from '../../support/you';

/**
 * BAR-76 (layout A): the plan's business count on the New profile row before the tap, inert with Change plan at the
 * count, the server's refusal in the drawer's banner, and a change down below the count refused in Billing. The
 * FakeApi's `paid.businessCaps` is the server's PAID_BUSINESS_CAPS.
 */

const personal: StubProfile = { ...office(OFFICE_B, 'Personal'), type: 'PERSONAL', personalDefault: true };
const PRINT = '55555555-5555-4555-8555-555555555761';
const SHOP = '55555555-5555-4555-8555-555555555762';
const sheet = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Switch' });

test('On Business, the New profile row reads 1 of 3, then 2 of 3 businesses, and still opens New profile', { tag: '@portal.business-cap.row-count' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), personal], paid: { plan: 'business', businessCaps: true } });
  const drawer = page.getByRole('dialog', { name: 'New profile' });

  await step('As a Business subscriber with one business, open the profile sheet', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
    await expect(youRow(page, 'Add a business')).toContainText('1 of 3 businesses');
    await expect(sheet(page).getByTestId('new-profile-change-plan')).toHaveCount(0);
  });

  await step('Create a second business from New profile', async () => {
    await youRow(page, 'Add a business').click();
    await drawer.getByLabel('Name').fill('Nour Print');
    await drawer.getByRole('radio', { name: /Business/ }).check();
    await drawer.getByRole('button', { name: 'Later' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.locator('#hp-profile-chip')).toContainText('Nour Print');
  });

  await step('Open the profile sheet again', async () => {
    await openProfileSheet(page);
    const row = youRow(page, 'Add a business');
    await expect(row).toContainText('2 of 3 businesses');
    await row.click();
    await expect(drawer).toBeVisible();
  });
});

test('At 3 of 3 businesses, New profile is inert and Change plan beside it opens Billing’s Change plan on Firm', { tag: '@portal.business-cap.row-at-cap' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(PRINT, 'Nour Print'), office(SHOP, 'Nour Shop'), personal], paid: { plan: 'business', businessCaps: true } });

  await step('As a Business subscriber with three businesses, open the profile sheet', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
    const row = youRow(page, 'Add a business');
    await expect(row).toContainText('3 of 3 businesses');
    await expect(row).toHaveAttribute('aria-disabled', 'true');
    await expect(sheet(page).getByTestId('new-profile-change-plan')).toHaveText('Change plan');
    await expectNoHorizontalOverflow(page, 'Profile sheet at the business count');
  });

  await step('Choose New profile', async () => {
    await youRow(page, 'Add a business').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'New profile' })).toHaveCount(0);
    await expect(page).not.toHaveURL(/newProfile/);
  });

  await step('Choose Change plan', async () => {
    await sheet(page).getByTestId('new-profile-change-plan').click();
    const pane = page.getByRole('dialog', { name: 'Change plan' });
    await expect(pane.getByRole('radio', { name: /^Firm/ })).toBeChecked();
  });
});

test('A create the server refuses at the plan’s count shows the plan’s limit in the drawer’s banner', { tag: '@portal.business-cap.refused' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(PRINT, 'Nour Print'), personal], paid: { plan: 'business', businessCaps: true } });
  const drawer = page.getByRole('dialog', { name: 'New profile' });

  await step('As a Business subscriber at 2 of 3, open New profile and fill in a business', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
    await youRow(page, 'Add a business').click();
    await drawer.getByLabel('Name').fill('Nour Shop');
    await drawer.getByRole('radio', { name: /Business/ }).check();
    await expect(drawer.getByLabel('Name')).toHaveValue('Nour Shop');
  });

  await step('The server refuses it (another tab took the last one); choose Later', async () => {
    api.once('POST', /^\/v1\/profiles$/, apiError(409, 'PLAN_LIMIT', { limit: 'businesses', plan: 'business', nextPlan: 'firm', canUpgrade: false, used: 3, cap: 3 }));
    await drawer.getByRole('button', { name: 'Later' }).click();
    await expect(drawer.getByTestId('plan-limit-notice')).toContainText('Business includes 3 businesses');
    expect(api.calls('POST', /^\/v1\/profiles$/)).toHaveLength(1);
  });
});

test('On Business with two businesses, Change plan › Solo is refused with the count and Confirm stays off', { tag: '@portal.business-cap.downgrade-refused' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(PRINT, 'Nour Print'), personal], paid: { plan: 'business', businessCaps: true } });
  const pane = page.getByRole('dialog', { name: 'Change plan' });

  await step('As a Business subscriber with two businesses, open Billing’s Change plan', async () => {
    await api.open(page, `/p/${OFFICE_A}?billing=true&step=change`);
    await expect(pane.getByTestId('change-row-business')).toContainText('Current');
  });

  await step('Choose Solo', async () => {
    await pane.getByRole('radio', { name: /^Solo/ }).check();
    await expect(pane.getByTestId('change-businesses-over')).toContainText('Solo includes 1 business · You have 2 businesses');
    await expect(page.getByTestId('change-confirm')).toBeDisabled();
    expect(api.calls('POST', '/v1/billing/plan-change')).toHaveLength(0);
  });
});

test('An included account at its business count sees the count and Write to us, and no address opens a plan list', { tag: '@portal.business-cap.included-account' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(PRINT, 'Nour Print'), office(SHOP, 'Nour Shop'), personal], paid: { plan: 'business', businessCaps: true, included: true } });

  await step('As an included account with three businesses, open the profile sheet', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
    await expect(youRow(page, 'Add a business')).toContainText('3 of 3 businesses');
    await expect(sheet(page).getByTestId('ask-for-business')).toHaveText('Write to us');
    await expect(sheet(page).getByTestId('new-profile-change-plan')).toHaveCount(0);
    await expectNoHorizontalOverflow(page, 'Profile sheet, included account');
  });

  await step('Open the address of Change plan', async () => {
    await api.open(page, `/p/${OFFICE_A}?billing=true&step=change&billingPlan=firm`);
    const billing = page.getByRole('dialog', { name: 'Billing' });
    await expect(billing.getByRole('heading', { level: 3 }).first()).toBeVisible();
    await expect(billing.getByRole('radio')).toHaveCount(0);
    await expect(billing.getByRole('button', { name: /Change plan|Subscribe|Confirm/ })).toHaveCount(0);
  });
});
