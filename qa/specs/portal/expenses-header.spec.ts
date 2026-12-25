import { test, expect } from '../../support/qa';
import { PROFILE, ReviewApi } from '../../support/reviewApi';

/** The Expenses header (MUT-2150): each place once, one row, what waits to be checked as one line, the old receipts addresses. */

const EXPENSES = `/p/${PROFILE}/expenses`;
/** To review filtered to expenses is Waiting for you's Check (MUT-2542). */
const IN_CHECK = /\/waiting\?(?=.*filter=check)(?=.*view=expenses)/;

for (const [name, size] of [['desktop', { width: 1280, height: 800 }], ['360 px', { width: 360, height: 740 }]] as const) {
  test(`Expenses shows each place once in one row at ${name}`, { tag: '@portal.expenses.header-one-row' }, async ({ page, step }) => {
    const api = new ReviewApi({ nav: true });
    await page.setViewportSize(size);
    await step('Open Expenses', async () => {
      await api.open(page, EXPENSES);
      await expect(page.getByRole('link', { name: /^Documents/ })).toHaveCount(1);
    });
    await step('Check is one line, never a tab or chip', async () => {
      await expect(page.locator('.hp-review-line')).toHaveCount(1);
      await expect(page.locator('.hp-review-line')).toHaveText(/Check · 3 ›/);
      await expect(page.getByRole('tab', { name: /^To review/ })).toHaveCount(0);
    });
    await step('The row does not wrap', async () => {
      const tops = await page.locator('.hp-expenses-nav .hp-section-tab').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
      expect(tops).toBe(1);
    });
  });
}

test('The old receipts addresses still land', { tag: '@portal.receipts.legacy-links' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true });
  await step('/expenses/receipts opens the grid', async () => {
    await api.open(page, `/p/${PROFILE}/expenses/receipts`);
    await expect(page).toHaveURL(/\/expenses\?.*layout=grid/);
  });
  await step('?view=review opens To review filtered to expenses', async () => {
    await page.goto(`${EXPENSES}?view=review`);
    await expect(page).toHaveURL(IN_CHECK);
  });
});

test('The line on Expenses opens To review filtered to expenses, with the same count', { tag: '@portal.review.from-expenses-line' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true });
  await step('Open Expenses and press the line', async () => {
    await api.open(page, EXPENSES);
    await page.locator('.hp-review-line').click();
    await expect(page).toHaveURL(IN_CHECK);
  });
  await step('The Expenses tab counts the three the line showed', async () => {
    await expect(page.getByRole('tab', { name: /^Expenses/ })).toContainText('3');
  });
});
