import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, expense } from '../../support/portalApi';

/**
 * MUT-1432 (help pattern, MUT-1445, pick A): an empty page on a wide portal offers its guide in one quiet row under the
 * ways to act: the guide icon, the guide's title and Hide. Expenses is the page every scenario uses (Receipts by email);
 * Income and Reports follow the same hook. Written for QA to record; none of it has been run yet.
 */

const EXPENSES = `/p/${OFFICE_A}/expenses`;
const WIDE = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 812 };
const row = (page: Page) => page.getByTestId('empty-guide');

const emptyApi = (over: Partial<NonNullable<ConstructorParameters<typeof FakeApi>[0]>> = {}) => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], ...over });

test('An empty Expenses page shows its ways to act and one quiet guide row', { tag: '@portal.help.empty-guide-row' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  const api = emptyApi();

  await step('Open Expenses on a desktop-width portal with nothing logged', async () => {
    await api.open(page, EXPENSES);
    await expect(page.getByTestId('way-type')).toBeVisible();
  });

  await step('Look under the ways to act', async () => {
    await expect(row(page)).toContainText('Receipts by email');
    await expect(row(page).getByRole('button', { name: 'Hide guide' })).toBeVisible();
  });
});

test('Pressing the guide row opens the guide from the end edge and closing it leaves the row there', { tag: '@portal.help.empty-guide-open' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  const api = emptyApi();
  await api.open(page, EXPENSES);

  await step('Press the guide row', async () => {
    await page.getByTestId('empty-guide-open').click();
    await expect(page.getByRole('dialog', { name: 'Receipts by email' })).toBeVisible();
  });

  await step('Close the guide', async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(row(page)).toBeVisible();
    await expect(page.getByTestId('empty-guide-open')).toBeFocused();
  });
});

test('Hide collapses the row, moves focus to the first way to act and offers Undo; it stays hidden after a reload', { tag: '@portal.help.empty-guide-hide' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  const api = emptyApi();
  await api.open(page, EXPENSES);

  await step('Press Hide guide', async () => {
    await page.getByRole('button', { name: 'Hide guide' }).click();
    await expect(row(page)).toHaveClass(/is-hidden/);
    await expect(page.getByTestId('way-type')).toBeFocused();
  });

  await step('Press Undo in the toast: the row comes back in place', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(row(page)).not.toHaveClass(/is-hidden/);
  });

  await step('Hide it again and reload', async () => {
    await page.getByRole('button', { name: 'Hide guide' }).click();
    await expect(row(page)).toHaveClass(/is-hidden/);
    await page.reload();
    await expect(page.getByTestId('way-type')).toBeVisible();
    await expect(row(page)).toHaveCount(0);
  });
});

test('A page with expenses shows no guide row', { tag: '@portal.help.empty-guide-data' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  const api = emptyApi({ expenses: [expense(1, { amount: '45.00', title: 'Paper' })] });

  await step('Open Expenses with one expense logged', async () => {
    await api.open(page, EXPENSES);
    await expect(page.getByRole('table', { name: 'Expenses' })).toBeVisible();
  });

  await step('Look for the guide row', async () => {
    await expect(row(page)).toHaveCount(0);
  });
});

test('At phone width the empty page shows its ways to act and no guide row', { tag: '@portal.help.empty-guide-narrow' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  const api = emptyApi();
  await api.open(page, EXPENSES);
  await expect(row(page)).toBeVisible();

  await step('Narrow the window to phone width', async () => {
    await page.setViewportSize(PHONE);
    await expect(page.getByTestId('way-type')).toBeVisible();
  });

  await step('Look for the guide row', async () => {
    await expect(row(page)).toHaveCount(0);
  });
});

test('No guide row in a tab session where a Tip card was drawn', { tag: '@portal.help.empty-guide-tip' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  await page.addInitScript(() => sessionStorage.setItem('mut-moment-tab', JSON.stringify({ id: 'tip.scan', at: '2026-12-08T09:00:00.000Z' })));
  const api = emptyApi();

  await step('Open an empty Expenses page after a Tip card was drawn in this tab', async () => {
    await api.open(page, EXPENSES);
    await expect(page.getByTestId('way-type')).toBeVisible();
  });

  await step('Look for the guide row', async () => {
    await expect(row(page)).toHaveCount(0);
  });
});

test('The guide row reads right to left in Arabic, in the dark theme', { tag: '@portal.help.empty-guide-rtl' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  await page.emulateMedia({ colorScheme: 'dark' });
  const api = emptyApi();

  await step('Open the empty Expenses page in Arabic', async () => {
    await api.open(page, EXPENSES, 'ar');
    await expect(row(page)).toContainText('الإيصالات بالبريد');
  });

  await step('Hide sits at the end edge, which is the left in right-to-left', async () => {
    const open = await page.getByTestId('empty-guide-open').boundingBox();
    const hide = await page.getByRole('button', { name: 'إخفاء الدليل' }).boundingBox();
    expect(hide!.x).toBeLessThan(open!.x);
    expect(hide!.width).toBeGreaterThanOrEqual(44);
    expect(hide!.height).toBeGreaterThanOrEqual(44);
  });
});

/**
 * MUT-1243: the "?" in a page head and in a record drawer head opens Help (the page's guides, then Ask for help).
 * Written for QA to record; none of it has been run yet.
 */
const helpApi = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], support: { threads: [] } });
const helpDrawer = (page: Page, name: string) => page.getByRole('dialog', { name: `Help · ${name}` });

test('The ? in the Expenses head opens Help, a guide opens over it and goes back, and closing Help leaves the page', { tag: '@portal.help.page-help' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  const api = helpApi();
  await api.open(page, EXPENSES);

  await step('Open Expenses and press the ? in the head', async () => {
    await page.getByTestId('help-button').click();
    await expect(helpDrawer(page, 'Expenses')).toBeVisible();
    await expect(helpDrawer(page, 'Expenses').getByRole('button', { name: 'Ask for help' })).toBeVisible();
  });

  await step('Press the Receipts by email row', async () => {
    await helpDrawer(page, 'Expenses').getByRole('button', { name: 'Receipts by email' }).click();
    await expect(page.getByRole('dialog', { name: 'Receipts by email' })).toBeVisible();
  });

  await step('Press back in the guide', async () => {
    await page.getByRole('dialog', { name: 'Receipts by email' }).getByRole('button', { name: 'Close' }).click();
    await expect(helpDrawer(page, 'Expenses')).toBeVisible();
  });

  await step('Close Help', async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('help-button')).toBeFocused();
    await expect(page.getByTestId('way-type')).toBeVisible();
  });
});

test('The ? in the Record expense drawer opens Help over it and closing Help keeps what was typed', { tag: '@portal.help.drawer-help' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  const api = helpApi();
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  await api.open(page, EXPENSES);

  await step('Open Record expense and type an amount', async () => {
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await drawer.getByLabel('Amount').fill('12.50');
  });

  await step('Press the ? in the drawer head', async () => {
    await drawer.getByTestId('help-button').click();
    await expect(helpDrawer(page, 'Expense')).toBeVisible();
    await expect(helpDrawer(page, 'Expense').getByRole('button', { name: 'Receipts by email' })).toBeVisible();
  });

  await step('Close Help', async () => {
    await page.keyboard.press('Escape');
    await expect(helpDrawer(page, 'Expense')).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel('Amount')).toHaveValue('12.50');
  });
});

test('Searching Help for a word finds the guide that holds it', { tag: '@portal.help.help-search' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  await helpApi().open(page, EXPENSES);

  await step('Open Help on Expenses and type co-owner', async () => {
    await page.getByTestId('help-button').click();
    await helpDrawer(page, 'Expenses').getByRole('searchbox', { name: 'Search guides' }).fill('co-owner');
    await expect(helpDrawer(page, 'Expenses').getByRole('button', { name: 'Add a co-owner' })).toBeVisible();
    await expect(helpDrawer(page, 'Expenses').getByRole('button', { name: 'Ask for help' })).toBeVisible();
  });
});

test('A page with no guide shows only Ask for help', { tag: '@portal.help.help-gap' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  // MUT-1455 gave Customers a guide; the Add client drawer's topic (customer-drawer) still has none
  await helpApi().open(page, `/p/${OFFICE_A}/clients?help=customer-drawer`);

  await step('Open Help on the Add client topic', async () => {
    const help = helpDrawer(page, 'Customer');
    await expect(help.getByRole('button', { name: 'Ask for help' })).toBeVisible();
    await expect(help.locator('.hp-help-row')).toHaveCount(1);
  });
});

test('Ask for help from Help opens Ask over the page with the page in what is attached', { tag: '@portal.help.ask-from-page' }, async ({ page, step }) => {
  await page.setViewportSize(WIDE);
  await helpApi().open(page, EXPENSES);

  await step('Open Help on Expenses and press Ask for help', async () => {
    await page.getByTestId('help-button').click();
    await helpDrawer(page, 'Expenses').getByRole('button', { name: 'Ask for help' }).click();
    await expect(page.getByRole('dialog', { name: 'Ask for help' })).toBeVisible();
  });

  await step('Open the context line', async () => {
    await page.getByRole('dialog', { name: 'Ask for help' }).getByRole('button', { name: 'Something else' }).click();
    await page.getByRole('dialog', { name: 'Ask for help' }).getByRole('button', { name: /attached/ }).click();
    await expect(page.getByRole('group', { name: 'What we send with your message' })).toContainText('expenses');
  });
});
