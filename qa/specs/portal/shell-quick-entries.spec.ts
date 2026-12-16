import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, office, type StubProfile } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-1935 (epic MUT-1928, option A): the ✦ corner's Add tiles, the phone's More quick entries on the portal. Each tile
 * closes the menu and opens the drawer that records its thing; a tile the profile can't use is hidden, never greyed.
 * Every /v1 call is answered by the in-memory API in qa/support/portalApi.ts.
 */

const personal: StubProfile = { ...office(OFFICE_B, 'Personal'), type: 'PERSONAL', personalDefault: true };
const PHONE = { width: 375, height: 812 };

const world = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), personal], clients: 2, invoicing: 'ready', cheques: {} });

test("The ✦ corner's Add tiles open their drawers; a personal profile has fewer; the phone sheet has the same tiles", { tag: '@portal.shell.special-quick-entries' }, async ({ page, step }) => {
  const api = world();
  const corner = page.getByRole('button', { name: 'Special features' });
  const menu = page.getByRole('menu', { name: 'Special features' });
  const tile = (name: string) => menu.getByRole('menuitem', { name, exact: true });

  await step('On a business profile, press ✦ and Expense, then close the drawer', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await corner.click();
    await expect(menu.locator('.hp-special-tile').first()).toHaveText('Issue a document');
    await expect(menu.locator('.hp-special-row')).toHaveText(['Reports', 'Currency exchange', 'Groups']);
    await tile('Expense').click();
    await expect(menu).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/expenses\\?newExpense=true$`));
    await expect(page.getByRole('dialog', { name: 'Record expense' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Record expense' })).toHaveCount(0);
  });

  await step('Press ✦ and Cheque in, then ✦ and Cheque out', async () => {
    await corner.click();
    await tile('Cheque in').click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed\\?view=received&newIncome=received$`));
    await expect(page.getByRole('dialog', { name: 'New income' })).toBeVisible();
    await page.keyboard.press('Escape');
    await corner.click();
    await tile('Cheque out').click();
    await expect(page.getByRole('dialog', { name: 'Record expense' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await step('Press ✦ and Issue a document on Expenses', async () => {
    await corner.click();
    await tile('Issue a document').click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/expenses\\?issueDocument=true$`));
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/expenses$`));
  });

  await step("Open the personal profile's ✦ menu, then press Escape", async () => {
    await page.goto(`/p/${OFFICE_B}/expenses`);
    await corner.click();
    const names = await menu.locator('.hp-special-tile').allTextContents();
    for (const hidden of ['Issue a document', 'Invoice', 'Cheque in', 'Allocation number']) expect(names).not.toContain(hidden);
    expect(names).toContain('Expense');
    await expect(menu.locator('[aria-disabled="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(corner).toBeFocused();
  });

  await step('At 375 px in Arabic, open ✦', async () => {
    await page.setViewportSize(PHONE);
    await page.goto('about:blank');
    await api.open(page, `/p/${OFFICE_A}/expenses`, 'ar');
    await page.getByRole('button', { name: 'ميزات خاصة' }).click();
    const sheet = page.getByRole('menu', { name: 'ميزات خاصة' });
    await expect(sheet.locator('.hp-special-tile').first()).toHaveText('إصدار مستند');
    await expect(sheet.locator('.hp-special-tile', { hasText: 'شيك وارد' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Special corner tiles, Arabic, 375');
  });
});
