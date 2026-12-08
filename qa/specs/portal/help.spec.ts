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
