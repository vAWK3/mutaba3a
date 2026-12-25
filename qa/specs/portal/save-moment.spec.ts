import type { Page } from '@playwright/test';
import { test, expect, type Step } from '../../support/qa';
import { OFFICE_A, office, type StubProfile } from '../../support/portal';
import { FakeApi, category } from '../../support/portalApi';
import { pickCategory } from '../../support/categoryPicker';

/**
 * The portal's save confirmation (MUT-628): after Save on a new expense or income the create is held for 6 s behind the
 * type's art, "[amount] for [profile] as [type]", Undo and Confirm. These specs drive it themselves (the shared fixture
 * confirms it for every other spec, except tests tagged @portal.<area>.save-moment / save-feedback).
 */

const office_ = category(1, 'Office supplies');
const EXPENSES = /^\/v1\/expenses$/;
const INCOME = /^\/v1\/income$/;

async function startExpense(page: Page, step: Step, profile: StubProfile = office(OFFICE_A, 'Nour Studio'), language: 'en' | 'ar' = 'en') {
  const api = new FakeApi({ profiles: [profile], clients: 1, categories: [office_] });
  const record = language === 'en' ? 'Record expense' : 'تسجيل مصروف';
  // A business with bills says Add expense on its list; the drawer it opens is still Record expense.
  const add = language === 'en' ? /^(Record|Add) expense$/ : /^(تسجيل مصروف|إضافة مصروف)$/;
  const drawer = page.getByRole('dialog', { name: record });
  await step(language === 'en' ? 'Open Expenses and choose Record expense' : 'Open Expenses in Arabic and choose تسجيل مصروف', async () => {
    await api.open(page, `/p/${profile.id}/expenses`, language);
    await page.getByRole('button', { name: add }).first().click();
    await expect(drawer).toBeVisible();
  });
  return { api, drawer };
}

async function fillAndSave(page: Page, step: Step, drawer: ReturnType<Page['getByRole']>, language: 'en' | 'ar' = 'en') {
  await step('Fill an amount and a category, then save', async () => {
    await drawer.getByLabel(language === 'en' ? 'Amount' : 'المبلغ').fill('12.50');
    await pickCategory(drawer.getByLabel(language === 'en' ? 'Category' : 'التصنيف'), 'Office supplies');
    await drawer.getByRole('button', { name: language === 'en' ? 'Save' : 'حفظ' }).click();
  });
}

test('Save an expense and wait: nothing is sent for 6 seconds, then it is, and Done plays', { tag: '@portal.expenses.save-moment' }, async ({ page, step }) => {
  const { api, drawer } = await startExpense(page, step);
  await fillAndSave(page, step, drawer);
  const moment = page.getByTestId('save-moment');

  await step('The confirmation names the amount, the profile and the type; nothing is sent yet', async () => {
    await expect(moment).toBeVisible();
    await expect(moment).toHaveAttribute('data-tone', 'playful');
    await expect(page.getByRole('dialog', { name: /12\.50.*Nour Studio.*Expense/ })).toBeVisible();
    await expect(moment.getByTestId('save-moment-confirm')).toBeFocused();
    expect(api.calls('POST', EXPENSES)).toHaveLength(0);
  });

  await step('Wait out the 6 seconds: it is sent once and Done plays', async () => {
    await expect.poll(() => api.calls('POST', EXPENSES).length, { timeout: 10_000 }).toBe(1);
    await expect(moment.getByTestId('save-moment-done')).toHaveText(/Done/);
    await expect(drawer).toHaveCount(0);
    await expect(moment).toHaveCount(0);
  });
});

test('Confirm skips the wait: the expense is sent at once and Done plays', { tag: '@portal.expenses.save-moment' }, async ({ page, step }) => {
  const { api, drawer } = await startExpense(page, step);
  await fillAndSave(page, step, drawer);

  await step('Press Confirm', async () => {
    expect(api.calls('POST', EXPENSES)).toHaveLength(0);
    await page.getByTestId('save-moment-confirm').click();
    await expect.poll(() => api.calls('POST', EXPENSES).length).toBe(1);
    await expect(page.getByTestId('save-moment-done')).toHaveText(/Done/);
    await expect(drawer).toHaveCount(0);
  });
  await expect(page.getByTestId('save-moment')).toHaveCount(0);
  expect(api.calls('POST', EXPENSES)).toHaveLength(1);
});

test('Undo and Escape send nothing and leave the drawer filled; saving again still works', { tag: '@portal.expenses.save-moment' }, async ({ page, step }) => {
  const { api, drawer } = await startExpense(page, step);
  await fillAndSave(page, step, drawer);

  await step('Press Undo', async () => {
    await page.getByTestId('save-moment-undo').click();
    await expect(page.getByTestId('save-moment')).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel('Amount')).toHaveValue('12.50');
    expect(api.calls('POST', EXPENSES)).toHaveLength(0);
  });

  await step('Save again and press Escape', async () => {
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('save-moment')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('save-moment')).toHaveCount(0);
    await expect(drawer).toBeVisible();
    expect(api.calls('POST', EXPENSES)).toHaveLength(0);
  });

  await step('Save a third time and press Enter: it is sent once', async () => {
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('save-moment')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect.poll(() => api.calls('POST', EXPENSES).length).toBe(1);
    await expect(drawer).toHaveCount(0);
  });
});

test('A firm profile gets the restrained confirmation', { tag: '@portal.expenses.save-moment' }, async ({ page, step }) => {
  const { drawer } = await startExpense(page, step, { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' });
  await fillAndSave(page, step, drawer);

  await step('The confirmation is restrained: no sparks', async () => {
    const moment = page.getByTestId('save-moment');
    await expect(moment).toHaveAttribute('data-tone', 'restrained');
    await expect(moment.locator('[data-part="sparks"]')).toBeHidden();
  });
  await step('Confirm', async () => {
    await page.getByTestId('save-moment-confirm').click();
    await expect(drawer).toHaveCount(0);
  });
});

test('An income save shows the income art; it is sent only after Confirm', { tag: '@portal.expenses.save-moment' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open Payments and choose + Add income', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await expect(drawer).toBeVisible();
  });

  await step('Save a received income entry', async () => {
    await drawer.getByLabel('Amount').fill('500');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    const moment = page.getByTestId('save-moment');
    await expect(moment).toBeVisible();
    await expect(moment.locator('[data-scene="save-income"]')).toBeVisible();
    await expect(page.getByRole('dialog', { name: /500\.00.*Nour Studio.*Income/ })).toBeVisible();
    expect(api.calls('POST', INCOME)).toHaveLength(0);
  });

  await step('Press Confirm', async () => {
    await page.getByTestId('save-moment-confirm').click();
    await expect.poll(() => api.calls('POST', INCOME).length).toBe(1);
    await expect(drawer).toHaveCount(0);
  });
});

test('In Arabic the confirmation reads right to left, in Arabic, and its fill drains toward the right', { tag: '@portal.expenses.save-moment' }, async ({ page, step }) => {
  const { drawer } = await startExpense(page, step, office(OFFICE_A, 'Nour Studio'), 'ar');
  await fillAndSave(page, step, drawer, 'ar');

  await step('The line, Undo and Confirm are Arabic; the fill is anchored at the start (right) edge', async () => {
    const moment = page.getByTestId('save-moment');
    await expect(moment).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await expect(page.getByRole('dialog', { name: /لـ«.*Nour Studio.*» كمصروف/ })).toBeVisible();
    await expect(moment.getByTestId('save-moment-undo')).toContainText('تراجع');
    await expect(moment.getByTestId('save-moment-confirm')).toHaveText('تأكيد');
    const anchored = await moment.locator('.sm-drain').evaluate((el) => {
      const origin = getComputedStyle(el).transformOrigin.split(' ')[0] ?? '';
      return Math.abs(parseFloat(origin) - (el as HTMLElement).offsetWidth) < 2 || origin === '100%';
    });
    expect(anchored).toBe(true);
  });
  await step('Confirm', async () => {
    await page.getByTestId('save-moment-confirm').click();
    await expect(drawer).toHaveCount(0);
  });
});

test('Reloading the page mid-countdown still creates the entry, and it is on the list afterwards', { tag: '@portal.expenses.save-moment' }, async ({ page, step }) => {
  const { api, drawer } = await startExpense(page, step);
  await drawer.getByLabel('Title').fill('Printer paper');
  await fillAndSave(page, step, drawer);

  await step('Reload before the 6 seconds are up', async () => {
    await expect(page.getByTestId('save-moment')).toBeVisible();
    expect(api.calls('POST', EXPENSES)).toHaveLength(0);
    await page.reload();
  });

  await step('The entry was created once and is listed', async () => {
    await expect.poll(() => api.calls('POST', EXPENSES).length).toBe(1);
    await expect(page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Printer paper/ })).toBeVisible();
  });
});
