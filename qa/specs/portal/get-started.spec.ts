import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-676 (ADR-345): the Get started card on Home and the hub under You. The steps and which are done are the
 * server's (FakeApi seeds them; the invoicing step follows the setup the person really finishes). A row opens its guide,
 * a finished step is ticked, Hide removes the card for good and the hub still lists everything. Arabic first.
 */

const HOME = `/p/${OFFICE_A}`;
const STEPS = ['invoicing', 'tax_authority', 'scan', 'claude'] as const;
const seed = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'details', taxAuthority: { plan: 'solo' }, getStarted: { steps: [...STEPS], done: ['scan'] } });
const card = (page: Page, name: string) => page.getByRole('region', { name });

test('Home shows the Get started card with the steps that apply and how far along the person is', { tag: '@portal.get-started.card-appears' }, async ({ page, step }) => {
  const api = seed();

  await step('Open Home in Arabic for a business with invoicing and the Tax Authority', async () => {
    await api.open(page, HOME, 'ar');
    await expect(card(page, 'ابدأ')).toBeVisible();
  });

  await step('Read the card in Arabic, right to left', async () => {
    const region = card(page, 'ابدأ');
    await expect(region.getByText('1 / 4')).toBeVisible();
    await expect(region.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    await expect(region.getByRole('button')).toHaveCount(5); // Hide and four rows
    await expect(region.getByRole('button', { name: 'ربط سلطة الضرائب' })).toBeVisible();
    await expect(region.getByRole('button', { name: 'إخفاء' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    expect(await region.evaluate((node) => node.compareDocumentPosition(document.querySelector('.hp-home-lanes')!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
    await attachScreenshot(page, 'ar-portal-get-started-card');
  });

  await step('Open Home in English', async () => {
    await api.open(page, HOME, 'en');
    const region = card(page, 'Get started');
    await expect(region.getByText('1 / 4')).toBeVisible();
    await expect(region.getByRole('button', { name: 'Connect the Tax Authority' })).toBeVisible();
    await expect(region.getByRole('button', { name: 'Scan your first receipt Done' })).toBeVisible();
    await expect(region).not.toContainText('₪');
  });
});

test('A step opens its guide over Home, and closing the guide leaves the card as it was', { tag: '@portal.get-started.step-opens-guide' }, async ({ page, step }) => {
  const api = seed();

  await step('Open Home in Arabic', async () => {
    await api.open(page, HOME, 'ar');
    await expect(card(page, 'ابدأ')).toBeVisible();
  });

  await step('Press the Tax Authority row', async () => {
    await card(page, 'ابدأ').getByRole('button', { name: 'ربط سلطة الضرائب' }).click();
    const dialog = page.getByRole('dialog', { name: 'الربط بسلطة الضرائب' });
    await expect(dialog).toBeVisible();
    expect(new URL(page.url()).searchParams.get('guide')).toBe('tax-authority');
    await attachScreenshot(page, 'ar-portal-get-started-guide');
  });

  await step('Close the guide: Home and the card are as they were', async () => {
    await page.getByRole('dialog', { name: 'الربط بسلطة الضرائب' }).getByRole('button', { name: 'إغلاق' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(card(page, 'ابدأ').getByText('1 / 4')).toBeVisible();
  });
});

test('Finishing the invoicing setup ticks its step on Home and the count goes up', { tag: '@portal.get-started.completed-step-ticks' }, async ({ page, step }) => {
  const api = seed();

  await step('Open Home in English; Invoicing details is not done', async () => {
    await api.open(page, HOME, 'en');
    const region = card(page, 'Get started');
    await expect(region.getByText('1 / 4')).toBeVisible();
    await expect(region.getByRole('button', { name: 'Invoicing details', exact: true })).toBeVisible();
  });

  await step('Open the invoicing setup at Numbering, answer it and finish', async () => {
    await api.open(page, `${HOME}/profiles/${OFFICE_A}/invoicing?step=numbering`, 'en');
    await expect(page.getByRole('heading', { level: 2, name: 'Numbering' })).toBeVisible();
    await page.getByRole('radio', { name: 'No, start from 1' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('setup-ready')).toBeVisible();
  });

  await step('Go back to Home: 2 / 4 and Invoicing details is ticked', async () => {
    await api.open(page, HOME, 'en');
    const region = card(page, 'Get started');
    await expect(region.getByText('2 / 4')).toBeVisible();
    await expect(region.getByRole('button', { name: 'Invoicing details Done' })).toBeVisible();
    await attachScreenshot(page, 'en-portal-get-started-ticked');
  });
});

test('Hide removes the card for good, and You › Get started still lists every step', { tag: '@portal.get-started.dismiss-removes' }, async ({ page, step }) => {
  const api = seed();

  await step('Open Home in English and press Hide', async () => {
    await api.open(page, HOME, 'en');
    await card(page, 'Get started').getByRole('button', { name: 'Hide' }).click();
    await expect(card(page, 'Get started')).toHaveCount(0);
  });

  await step('Reload Home: the card stays gone', async () => {
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(card(page, 'Get started')).toHaveCount(0);
  });

  await step('Open You › Get started: all four steps, the finished one ticked', async () => {
    await api.open(page, `${HOME}/you/get-started`, 'en');
    const main = page.locator('.hp-you-box');
    await expect(main.getByRole('button')).toHaveCount(4);
    await expect(main.getByRole('button', { name: 'Scan your first receipt Done' })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Connect the Tax Authority' })).toBeVisible();
    await attachScreenshot(page, 'en-portal-get-started-hub');
  });
});
