import { expect, type Page } from '@playwright/test';
import type { Step } from './qa';

/**
 * MUT-425: the account menu became the You page; MUT-426's You island opens it, and the parts are a tab away. MUT-1389
 * (Model 2): the island opens Account and the page is the person's only; the profile switcher and everything that
 * belongs to a profile are the profile chip's sheet (`openProfileSheet`). By class, not by name, so a spec reads the
 * same in Arabic. Shared by the stubbed portal specs and the live ones.
 */

/** MUT-1577 (ADR-49x): the You tabs are Settings groups. `app` is the list itself (Language sits there). */
export type YouPart = 'account' | 'plan' | 'notifications' | 'privacy' | 'ways' | 'about' | 'app' | 'help';
const PART_GROUP: Record<YouPart, string | null> = { account: 'security', plan: 'plan', notifications: 'notifications', privacy: 'privacy', ways: 'ways', about: 'about', app: null, help: 'help' };

/** MUT-1389, MUT-1658: the profile chip's sheet (switch profile, a gear on each other profile, the open profile's settings, New profile). Already open: left open. */
export async function openProfileSheet(page: Page): Promise<void> {
  const chip = page.locator('#hp-profile-chip');
  if ((await chip.getAttribute('aria-expanded')) !== 'true') await chip.click();
  await expect(page.getByRole('dialog').locator('.hp-you-box').first()).toBeVisible();
}

/** MUT-1661: Reports is the first row of the ✦ More menu. Opens the menu and returns that row (the menu is left open). */
export async function openReportsRow(page: Page, language: 'en' | 'ar' | 'he' = 'en') {
  const corner = page.locator('#hp-special');
  if ((await corner.getAttribute('aria-expanded')) !== 'true') await corner.click();
  const row = page.getByRole('menu').getByRole('menuitem', { name: language === 'ar' ? 'التقارير' : language === 'he' ? 'דוחות' : 'Reports' });
  await expect(row).toBeVisible();
  return row;
}

/** MUT-1658: the sheet's door: the open profile's settings page. */
export async function openOpenProfileSettings(page: Page): Promise<void> {
  // MUT-2540: with the sidebar on the sheet only switches; the open business's settings are on Business
  await page.locator('.hp-sidebar [data-place="business"]').click();
  await page.locator('[data-testid="business-page"] a.hp-room-row[data-card="details"]').click();
  await expect(page.getByTestId('profile-page')).toBeVisible();
}

export async function openYou(page: Page, part: YouPart = 'account'): Promise<void> {
  const island = page.locator('.hp-island');
  // Already on Settings, a second press would leave the page (MUT-426 D7), so only the group's row is pressed
  if ((await island.getAttribute('aria-current')) !== 'page') await island.click();
  const list = page.locator('nav.hp-settings-list');
  // Below 760 px an open group is its own page and hides the list: back to the list address first. Only at a group's
  // address: at the list's own address a list not yet drawn would reload the page, and its counts would go out late.
  if (/\/settings\/./.test(page.url()) && !(await list.isVisible())) await page.goto(page.url().replace(/\/settings\/.*$/, '/settings'));
  await expect(list).toBeVisible();
  const group = PART_GROUP[part];
  // MUT-2620: Plan is the one row of the list that is a button: it opens the subscription over Settings.
  if (part === 'plan') {
    await list.getByRole('button', { name: /^(Plan|الاشتراك|מינוי)/ }).click();
    await expect(page).toHaveURL(/[?&]billing=true/);
    return;
  }
  if (group) {
    const row = list.locator(`a[href*="/settings/${group}"]`);
    await row.click();
    await expect(row).toHaveAttribute('aria-current', 'page');
  }
}

/**
 * Sign out and Close my account live on the second screen of Account: its one row, then the page it opens.
 * The row is a link, so it is found by its label, not as a button.
 */
export async function openYouEnd(page: Page): Promise<void> {
  await openYou(page, 'app');
  // MUT-2620: with the sidebar on, Sign out and Close my account are on the list itself; nothing to open.
  const row = page.locator('nav.hp-settings-list a[href*="/settings/end"]');
  if (!(await row.count())) return;
  await row.click();
  await expect(page).toHaveURL(/\/settings\/end/);
}

/** A row on the You page by its title: rows also carry a second line, so the name starts with the title. */
export const youRow = (page: Page, title: string) => page.getByRole('button', { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });

/** MUT-464, MUT-1577: switch the portal language with Settings' Language row, then go back to the page it was on (the island is one history entry). */
export async function switchLanguage(page: Page, step: Step, label: 'EN' | 'عربي', dir: 'ltr' | 'rtl') {
  await step(`Switch the portal to ${label === 'EN' ? 'English' : 'Arabic'} in Settings, then go back`, async () => {
    await openYou(page, 'app');
    await page.locator('.hp-langctl').getByRole('radio', { name: label === 'EN' ? 'English' : 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await page.goBack();
  });
}

/** MUT-2620: with the sidebar on, Sign out is a row of Settings; without it, the page's own button (MUT-1577), the later one. */
export const signOutButton = (page: Page) => page.getByRole('button', { name: 'Sign out', exact: true }).filter({ visible: true }).last();
