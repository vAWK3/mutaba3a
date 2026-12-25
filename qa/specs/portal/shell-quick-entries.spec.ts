import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, office, type StubProfile } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { INVOICES, IncomeInvoicesApi } from '../../support/incomeInvoicesApi';

/**
 * MUT-1935 (epic MUT-1928, option A): the ✦ corner's Add tiles, the phone's More quick entries on the portal. Each tile
 * closes the menu and opens the drawer that records its thing; a tile the profile can't use is hidden, never greyed.
 * Every /v1 call is answered by the in-memory API in qa/support/portalApi.ts.
 */

const personal: StubProfile = { ...office(OFFICE_B, 'Personal'), type: 'PERSONAL', personalDefault: true };
const PHONE = { width: 375, height: 812 };

const world = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), personal], clients: 2, invoicing: 'ready', cheques: {} });

test('+ opens each form over the page; a personal profile has fewer; the phone has the same +', { tag: '@portal.shell.special-quick-entries' }, async ({ page, step }) => {
  const api = world();
  const plus = page.getByRole('button', { name: 'New', exact: true });
  const menu = page.getByRole('menu', { name: 'New' });
  const item = (name: string) => menu.getByRole('menuitem', { name, exact: true });

  await step('On a business profile, press + and Expense, then close the form: the same page', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await plus.click();
    await item('Expense').click();
    await expect(menu).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed\\?create=expense$`));
    await expect(page.getByRole('dialog', { name: 'Record expense' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Record expense' })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed$`));
  });

  await step('Press + and Cheque in, then + and Cheque out', async () => {
    await plus.click();
    await item('Cheque in').click();
    const income = page.getByRole('dialog', { name: 'New income' });
    await expect(income).toBeVisible();
    // MUT-1942: the drawer is already on the Cheque method, its drop zone showing
    await expect(income.getByRole('radio', { name: 'Cheque' })).toBeChecked();
    await expect(income.getByTestId('cheque-drop')).toBeVisible();
    await page.keyboard.press('Escape');
    await plus.click();
    await item('Cheque out').click();
    const expense = page.getByRole('dialog', { name: 'Record expense' });
    await expect(expense).toBeVisible();
    await expect(expense.getByRole('button', { name: 'Cheque', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(expense.getByTestId('cheque-drop')).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await step('Press + and Invoice or receipt', async () => {
    await plus.click();
    await item('Invoice or receipt').click();
    const issue = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(issue).toBeVisible();
    await issue.getByRole('button', { name: 'Close' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed$`));
  });

  await step("Open the personal profile's + menu, then press Escape", async () => {
    await page.goto(`/p/${OFFICE_B}/expenses`);
    await plus.click();
    await expect(item('Expense')).toBeVisible();
    for (const hidden of ['Invoice or receipt', 'From another program', 'Cheque in', 'Allocation number']) await expect(item(hidden)).toHaveCount(0);
    await expect(menu.locator('[aria-disabled="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(plus).toBeFocused();
  });

  await step('At 375 px in Arabic, open +', async () => {
    await page.setViewportSize(PHONE);
    await page.goto('about:blank');
    await api.open(page, `/p/${OFFICE_A}/expenses`, 'ar');
    await page.getByRole('button', { name: 'جديد', exact: true }).click();
    const sheet = page.getByRole('menu', { name: 'جديد' });
    await expect(sheet.getByRole('menuitem', { name: 'فاتورة أو إيصال' })).toBeVisible();
    await expect(sheet.getByRole('menuitem', { name: 'شيك وارد' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'The + menu, Arabic, 375');
  });
});

/** MUT-1941: + › From another program opens the Add invoices drawer over the page; Review walks the dropped batch. */
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 qa') });

test('+ › From another program: drop two PDFs, review 1 of 2, Approve and next twice, two income rows', { tag: '@portal.shell.special-quick-entries' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ seed: 'empty' });
  const add = page.getByRole('dialog', { name: 'Invoice', exact: true });
  const review = page.getByRole('dialog', { name: 'Invoice issued elsewhere' });

  await step('Press + and From another program', async () => {
    await api.open(page, INVOICES);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menu', { name: 'New' }).getByRole('menuitem', { name: 'From another program', exact: true }).click();
    await expect(add).toBeVisible();
    await expect(page).toHaveURL(/create=invoice$/);
    await expect(add.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  await step('Drop two PDFs', async () => {
    await add.getByTestId('invoice-input').setInputFiles([pdf('a.pdf'), pdf('b.pdf')]);
    await expect(add.getByRole('button', { name: 'Review' })).toBeEnabled({ timeout: 30_000 });
  });

  await step('Press Review: the wide review opens on the first of two', async () => {
    await add.getByRole('button', { name: 'Review' }).click();
    await expect(review).toBeVisible();
    await expect(review.getByText('1 of 2')).toBeVisible();
  });

  await step('Approve and next, twice', async () => {
    await review.getByRole('button', { name: 'Approve and next' }).click();
    await expect(review.getByText('2 of 2')).toBeVisible();
    await review.getByRole('button', { name: 'Approve and next' }).click();
    await expect(review).toHaveCount(0);
    await expect(page).not.toHaveURL(/create=/);
    const approved = api.calls('POST', /\/income-invoices\/approve$/).flatMap((c) => (c.body as { items?: unknown[] }).items ?? []);
    expect(approved).toHaveLength(2);
  });
});
