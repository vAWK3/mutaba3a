import { expect, type Page } from '@playwright/test';
import type { Step } from './qa';

/**
 * MUT-425: the account menu became the You page; MUT-426's You island opens it, and the parts are a tab away. MUT-1389
 * (Model 2): the island opens Account and the page is the person's only; the profile switcher and everything that
 * belongs to a profile are the profile chip's sheet (`openProfileSheet`). By class, not by name, so a spec reads the
 * same in Arabic. Shared by the stubbed portal specs and the live ones.
 */

export type YouPart = 'account' | 'notifications' | 'app' | 'help';
const PART_INDEX: Record<YouPart, number> = { account: 0, notifications: 1, app: 2, help: 3 };

/** MUT-1389: the profile chip's sheet (switch profile, «This profile», New and Manage profiles). Already open: left open. */
export async function openProfileSheet(page: Page): Promise<void> {
  const chip = page.locator('#hp-profile-chip');
  if ((await chip.getAttribute('aria-expanded')) !== 'true') await chip.click();
  await expect(page.getByRole('dialog').locator('.hp-you-box').first()).toBeVisible();
}

export async function openYou(page: Page, part: YouPart = 'account'): Promise<void> {
  const island = page.locator('.hp-island');
  // Already on You, a second press would leave the page (MUT-426 D7), so only the part tab is pressed
  if ((await island.getAttribute('aria-current')) !== 'page') await island.click();
  const tabs = page.locator('nav.hp-section-tabs--segmented');
  await expect(tabs).toBeVisible();
  await tabs.getByRole('link').nth(PART_INDEX[part]).click();
  await expect(tabs.getByRole('link').nth(PART_INDEX[part])).toHaveAttribute('aria-current', 'page');
}

/**
 * Sign out and Close my account live on the second screen of Account: its one row, then the page it opens.
 * The row is a link, so it is found by its label, not as a button.
 */
export async function openYouEnd(page: Page): Promise<void> {
  await openYou(page, 'account');
  await page.getByRole('link', { name: /^Sign out or close account/ }).click();
  await expect(page).toHaveURL(/\/you\/account\/end/);
}

/** A row on the You page by its title: rows also carry a second line, so the name starts with the title. */
export const youRow = (page: Page, title: string) => page.getByRole('button', { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });

/** MUT-464: switch the portal language on You › App, then go back to the page it was on (the island and the tab are two history entries). */
export async function switchLanguage(page: Page, step: Step, label: 'EN' | 'عربي', dir: 'ltr' | 'rtl') {
  await step(`Switch the portal to ${label === 'EN' ? 'English' : 'Arabic'} on You › App, then go back`, async () => {
    await openYou(page, 'app');
    await page.locator('.hp-lang').getByRole('button', { name: label }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await page.goBack();
    await page.goBack();
  });
}

