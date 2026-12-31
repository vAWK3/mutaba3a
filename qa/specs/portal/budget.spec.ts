import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { accountantOf, budget2027, budgetWorld, call, every, marchSoFar, openAs, sixMonths } from '../../support/budgetServer';

/** MUT-1520 (epic MUT-1513, ADR-743): budgets, the portal over the server's own app (qa/support/budgetServer.ts). */
const row = (page: Page, name: string) => page.getByTestId('budget-row').filter({ has: page.getByRole('button', { name, exact: true }) });

test('Build the first budget from six months of records', { tag: '@portal.budget.build-from-history' }, async ({ page, step }) => {
  const w = await budgetWorld();
  await sixMonths(w);
  const drawer = page.getByRole('dialog', { name: '2027 budget' });
  await step('Press Budget in the sidebar: the builder is open, filled from the last 6 months', async () => {
    await openAs(page, w, `/p/${w.studio}`);
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Budget' }).click();
    await expect(drawer.getByText('From the last 6 months')).toBeVisible();
    await expect(drawer.getByLabel('Amount for Office Rent (ILS)')).toHaveValue('4200');
    await expect(drawer.getByLabel('Amount for Software & Subscriptions (USD)')).toHaveValue('310');
    await expect(drawer.getByTestId('budget-suggest-some')).toContainText('InsuranceJanuary');
  });
  await step('Untick fuel and change ads to 1,800', async () => {
    await drawer.getByRole('checkbox', { name: 'Travel & Transport' }).uncheck();
    await drawer.getByLabel('Amount for Marketing & Ads (ILS)').fill('1,800');
  });
  await step('Press Add: the draft shows March with the edited amount', async () => {
    await drawer.getByTestId('budget-builder-add').click();
    await expect(page.getByText('5 lines added')).toBeVisible();
    await expect(page.getByTestId('budget-status')).toContainText('Draft');
    await expect(row(page, 'Marketing & Ads')).toContainText('₪1,800');
    await expect(row(page, 'Travel & Transport')).toHaveCount(0);
  });
});

test('Build a budget by answering questions, with no history', { tag: '@portal.budget.build-from-questions' }, async ({ page, step }) => {
  const w = await budgetWorld();
  const drawer = page.getByRole('dialog');
  await step('Open Budget on a new business: the sets are open, nothing is suggested', async () => {
    await openAs(page, w, `/p/${w.studio}/budget`);
    await expect(drawer.getByRole('switch', { name: 'Workplace' })).toHaveAttribute('aria-checked', 'true');
    await expect(drawer.getByTestId('budget-suggestion')).toHaveCount(0);
  });
  await step('Answer rent and monthly income, then turn Workplace off: the answer stays', async () => {
    await drawer.getByLabel('Office Rent (ILS)').fill('4200');
    await drawer.getByLabel('Monthly income (ILS)').fill('15000');
    await drawer.getByRole('switch', { name: 'Workplace' }).click();
    await expect(drawer.getByLabel('Office Rent (ILS)')).toHaveValue('4200');
    await expect(drawer.getByLabel('Utilities (ILS)')).toHaveCount(0);
  });
  await step('Press Add 2 lines, then Undo: the page is empty again', async () => {
    await drawer.getByRole('button', { name: 'Add 2 lines' }).click();
    await expect(row(page, 'Office Rent')).toContainText('₪4,200');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('No budget for 2027')).toBeVisible();
  });
});

test('The month: spent against planned, in two currencies', { tag: '@portal.budget.month' }, async ({ page, step }) => {
  const w = await budgetWorld();
  await budget2027(w);
  await marchSoFar(w);
  await step('Open Budget in March: only ads is red, by how much it is over', async () => {
    await openAs(page, w, `/p/${w.studio}/budget`);
    await expect(row(page, 'Marketing & Ads')).toContainText('Over by ₪320');
    await expect(page.getByTestId('budget-over')).toHaveCount(1);
    await expect(row(page, 'Travel & Transport')).toContainText('₪460');
    await expect(row(page, 'Software & Subscriptions')).toContainText('$14');
  });
  await step('Everything in shekels names the rate and its day', async () => {
    await expect(page.getByTestId('budget-figures')).toContainText('₪6,800 + $310');
    await expect(page.getByTestId('budget-rates')).toContainText('$1 = ₪3.65');
    await expect(page.getByTestId('budget-rates')).toContainText('European Central Bank');
  });
  await step('Press USD: the dollar lines alone', async () => {
    await page.getByRole('tab', { name: 'USD' }).click();
    await expect(page.getByTestId('budget-row')).toHaveCount(1);
    await page.getByRole('tab', { name: 'All in ILS' }).click();
  });
  await step('Office supplies had no line: add one from Not budgeted', async () => {
    await page.getByRole('button', { name: 'Add line: Office Supplies' }).click();
    const drawer = page.getByRole('dialog', { name: 'New line' });
    await drawer.getByLabel('Amount').fill('300');
    await drawer.getByTestId('budget-line-save').click();
    await expect(row(page, 'Office Supplies')).toContainText('₪40');
    await expect(page.getByTestId('budget-loose')).toHaveCount(0);
  });
  await step('Press next month: April has the budget alone', async () => {
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByTestId('budget-month')).toHaveText('April 2027');
    await expect(page.getByRole('columnheader', { name: 'Remaining' })).toHaveCount(0);
  });
});

test('Approve a budget, undo it, and approve again', { tag: '@portal.budget.approve' }, async ({ page, step }) => {
  const w = await budgetWorld();
  await budget2027(w, { draft: true });
  await step('Press Approve: the draft mark leaves', async () => {
    await openAs(page, w, `/p/${w.studio}/budget`);
    await page.getByTestId('budget-approve').click();
    await expect(page.getByText('2027 budget approved')).toBeVisible();
    await expect(page.getByTestId('budget-status')).toHaveCount(0);
  });
  await step('Press Undo: it is a draft again', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('budget-approve')).toBeVisible();
  });
  await step('Approve again: it stays approved after a reload', async () => {
    await expect(page.getByTestId('budget-status')).toHaveAttribute('data-state', 'draft');
    await page.getByTestId('budget-approve').click();
    await expect(page.getByTestId('budget-status')).toHaveCount(0);
    await page.reload();
    await expect(row(page, 'Office Rent')).toBeVisible();
    await expect(page.getByTestId('budget-status')).toHaveCount(0);
  });
});

test('Change a line of an approved budget from this month, then an earlier month', { tag: '@portal.budget.edit-line' }, async ({ page, step }) => {
  const w = await budgetWorld();
  await budget2027(w);
  await openAs(page, w, `/p/${w.studio}/budget`);
  const drawer = page.getByRole('dialog', { name: 'Travel & Transport' });
  await step('Open fuel and change it to 1,300: January and February keep 1,100', async () => {
    await row(page, 'Travel & Transport').getByRole('button').click();
    await expect(drawer.getByLabel('Applies from')).toHaveValue('2027-03');
    await expect(drawer.getByTestId('budget-earlier')).toContainText('Jan – Feb₪1,100');
    await drawer.getByLabel('Amount').fill('1300');
    await drawer.getByTestId('budget-line-save').click();
    await expect(row(page, 'Travel & Transport')).toContainText('₪1,300');
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(row(page, 'Travel & Transport')).toContainText('₪1,100');
  });
  await step('Open it again: History says who changed what', async () => {
    await row(page, 'Travel & Transport').getByRole('button').click();
    await expect(drawer.getByTestId('budget-history')).toContainText('Changed by Rana Haddad');
    await expect(drawer.getByTestId('budget-history')).toContainText('Mar – Dec · ₪1,100 → ₪1,300');
  });
  await step('Press Change earlier months and set the whole year to 1,000', async () => {
    await drawer.getByTestId('budget-change-earlier').click();
    await drawer.getByLabel('When').selectOption('every');
    await drawer.getByLabel('Amount').fill('1000');
    await drawer.getByTestId('budget-line-save').click();
    await expect(row(page, 'Travel & Transport')).toContainText('₪1,000');
  });
  await step('Delete ads from now on: February keeps it, March does not; Undo brings it back', async () => {
    await row(page, 'Marketing & Ads').getByRole('button').click();
    await page.getByTestId('budget-line-remove').click();
    await page.getByRole('group', { name: /^Delete “Marketing & Ads” from March 2027/ }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('“Marketing & Ads” deleted')).toBeVisible();
    await expect(row(page, 'Marketing & Ads')).toHaveCount(1);
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(row(page, 'Office Rent')).toBeVisible();
    await expect(row(page, 'Marketing & Ads')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(row(page, 'Marketing & Ads')).toHaveCount(1);
  });
});

test('Plan money between two of my profiles', { tag: '@portal.budget.transfer' }, async ({ page, step }) => {
  const w = await budgetWorld();
  await budget2027(w);
  await call(w, 'POST', '/v1/budgets', { fiscalYear: 2027 }, { profile: w.owner.personalId });
  await step('Add a line to Personal, 9,000 every month', async () => {
    await openAs(page, w, `/p/${w.studio}/budget`);
    await page.getByTestId('budget-add-line').click();
    const drawer = page.getByRole('dialog', { name: 'New line' });
    await drawer.getByText('Between your profiles', { exact: true }).click();
    await drawer.getByLabel('Amount').fill('9000');
    await drawer.getByTestId('budget-line-save').click();
    await expect(page.getByTestId('budget-group-transfers')).toContainText('To: Personal');
  });
  await step('It is in no total', async () => {
    await expect(page.getByTestId('budget-figures')).toContainText('₪6,800 + $310');
  });
  await step('Open Personal’s budget: the same line, from Rana Studio', async () => {
    await page.goto(`/p/${w.owner.personalId}/budget`);
    await expect(page.getByTestId('budget-group-transfers')).toContainText('From: Rana Studio₪9,000');
  });
});

test('The accountant prepares, the owner is told and approves', { tag: '@portal.budget.accountant-prepares' }, async ({ page, browser, step }) => {
  const w = await budgetWorld();
  await sixMonths(w);
  const samer = await accountantOf(w);
  await step('As the accountant, open the client’s book, press Budget and add the suggested lines', async () => {
    await openAs(page, w, `/client-books/${w.studio}`, { who: samer });
    await page.getByText('Budget', { exact: true }).click();
    await page.getByTestId('budget-builder-add').click();
    await expect(page.getByTestId('budget-status')).toContainText('Draft');
    await expect(page.getByTestId('budget-approve')).toHaveCount(0);
  });
  await step('As the owner, the bell says a budget waits; it opens the draft', async () => {
    const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
    const mine = await context.newPage();
    await openAs(mine, w, `/p/${w.studio}`);
    await mine.getByRole('button', { name: /Notifications/ }).click();
    await mine.getByText('Budget ready for your approval').click();
    await expect(mine.getByTestId('budget-prepared')).toContainText('Prepared by accountant');
    await mine.getByTestId('budget-approve').click();
    await expect(mine.getByText('2027 budget approved')).toBeVisible();
    await context.close();
  });
});

test('An accountant with read access reads the budget and changes nothing', { tag: '@portal.budget.read-only' }, async ({ page, step }) => {
  const w = await budgetWorld({ accountantWrite: false });
  await budget2027(w);
  await marchSoFar(w);
  const samer = await accountantOf(w);
  await step('Open the client’s book and press Budget', async () => {
    await openAs(page, w, `/client-books/${w.studio}`, { who: samer });
    await page.getByText('Budget', { exact: true }).click();
    await expect(row(page, 'Marketing & Ads')).toContainText('₪1,500');
    await expect(page.getByTestId('budget-page').getByText('Read only')).toBeVisible();
    await expect(page.getByTestId('budget-add-line')).toHaveCount(0);
  });
  await step('Open a line: its fields are off and there is no Save', async () => {
    await row(page, 'Office Rent').getByRole('button').click();
    await expect(page.getByLabel('Amount')).toBeDisabled();
    await expect(page.getByTestId('budget-line-save')).toHaveCount(0);
  });
});

test('Starter has 25 lines, then the way to more', { tag: '@portal.budget.starter-limit' }, async ({ page, step }) => {
  const w = await budgetWorld({ starter: true });
  const customers = [];
  for (let i = 1; i <= 25; i += 1) customers.push((await call(w, 'POST', '/v1/customers', { name: `Customer ${i}` })).id);
  await call(w, 'POST', '/v1/budgets', { fiscalYear: 2027, lines: customers.map((customerId) => ({ direction: 'IN', customerId, currency: 'ILS', amounts: every('100.00') })) });
  await step('Add a 26th line: refused in the drawer', async () => {
    await openAs(page, w, `/p/${w.studio}/budget`);
    await page.getByTestId('budget-add-line').click();
    const drawer = page.getByRole('dialog', { name: 'New line' });
    await drawer.getByLabel('Amount').fill('50');
    await drawer.getByTestId('budget-line-save').click();
    await expect(drawer.getByTestId('budget-limit')).toContainText('Your plan includes 25 lines');
    // ADR-811: the in-process server has payments closed, as live, so no upgrade is offered.
    await expect(drawer.getByRole('button', { name: 'Upgrade to Pro' })).toHaveCount(0);
    await expect(drawer.getByLabel('Amount')).toHaveValue('50');
    await page.keyboard.press('Escape');
  });
  await step('Next year’s budget is on a paid plan', async () => {
    await page.getByRole('radio', { name: '2028' }).click();
    await expect(page.getByTestId('budget-limit')).toContainText('next year');
  });
});

test('Expenses by category, read against the approved budget', { tag: '@portal.budget.glimpse' }, async ({ page, step }) => {
  const w = await budgetWorld();
  const made = await budget2027(w, { draft: true });
  await marchSoFar(w);
  await step('While the budget is a draft, Expenses has no By category', async () => {
    await openAs(page, w, `/p/${w.studio}/expenses`);
    await expect(page.getByRole('heading', { level: 1, name: 'Expenses' })).toBeVisible();
    await expect.poll(() => w.calls.includes('GET /v1/budgets/glimpse')).toBe(true);
    await expect(page.getByRole('link', { name: 'By category' })).toHaveCount(0);
  });
  await step('Approved: By category shows each category beside its budget, red only when over', async () => {
    await call(w, 'POST', `/v1/budgets/${made.budget.id}/approve`, undefined, { version: 1 });
    await page.reload();
    await page.getByRole('link', { name: 'By category' }).click();
    const list = page.getByTestId('expense-categories');
    await expect(list.getByRole('listitem').filter({ hasText: 'Marketing & Ads' })).toContainText('Over by ₪320');
    await expect(list.getByRole('listitem').filter({ hasText: 'Travel & Transport' })).toContainText('of ₪1,100');
    await expect(list.getByRole('listitem').filter({ hasText: 'Office Supplies' })).not.toContainText('of ');
  });
  await step('Press Budget: the same month of the budget', async () => {
    await page.getByTestId('budget-glimpse-link').click();
    await expect(page.getByTestId('budget-month')).toHaveText('March 2027');
  });
});

test('Start the financial year in April', { tag: '@portal.budget.financial-year' }, async ({ page, step }) => {
  const w = await budgetWorld();
  await call(w, 'POST', '/v1/budgets', { fiscalYear: 2027, lines: [{ direction: 'OUT', categoryId: w.categories['Insurance'], currency: 'ILS', amounts: { '2027-05': '3600.00' } }] });
  await step('In the profile’s settings, pick April', async () => {
    await openAs(page, w, `/p/${w.studio}/profiles/${w.studio}`);
    await page.getByLabel('Financial year starts').selectOption({ label: 'April' });
    await expect.poll(() => w.calls.includes('PUT /v1/profile/fiscal-year')).toBe(true);
    await expect(page.getByLabel('Financial year starts')).toBeEnabled();
  });
  await step('The draft runs April to March, and the insurance is still in May', async () => {
    await page.goto(`/p/${w.studio}/budget?year=2027&month=2027-05`);
    await expect(page.getByRole('radio', { name: '2027/28' })).toHaveAttribute('aria-checked', 'true');
    await expect(row(page, 'Insurance')).toContainText('₪3,600');
  });
});

test('Personal, in Arabic: right to left, personal words, one view', { tag: '@portal.budget.personal-arabic' }, async ({ page, step }) => {
  const w = await budgetWorld();
  const drawer = page.getByRole('dialog', { name: 'موازنة 2027' });
  await step('افتح الموازنة على الملف الشخصي: أسئلة البيت والمواصلات والعائلة', async () => {
    await openAs(page, w, `/p/${w.owner.personalId}/budget`, { language: 'ar' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(drawer.getByRole('switch', { name: 'السكن والبيت' })).toHaveAttribute('aria-checked', 'true');
    await expect(drawer.getByRole('switch', { name: 'العائلة والترفيه' })).toBeVisible();
  });
  await step('اكتب الإيجار بأرقام عربية وأضف البند', async () => {
    await drawer.getByLabel('الإيجار (ILS)').fill('٣٢٠٠');
    await drawer.getByRole('button', { name: 'إضافة بند واحد' }).click();
    await expect(page.getByTestId('budget-group-everyMonth')).toContainText('الإيجار');
    await expect(page.getByTestId('budget-month')).toHaveText('آذار 2027');
    await expect(page.getByTestId('budget-status')).toContainText('مسودة');
  });
});
