import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, category, expense, splitExpenseVat, stampAllocationNumber } from '../../support/portalApi';
import { pickCategory } from '../../support/categoryPicker';

/**
 * MUT-574 (MUT-1943 + phase 2): the allocation number check in the portal. The fake Tax Authority
 * (qa/support/portalApi.ts) knows 245024664, an Acme Digital Ltd. invoice of 7,080.00 (6,000.00 + 1,080.00 VAT) dated
 * 2026-09-02; any other number is unknown. A file named invoice-245024664.pdf is read with that number and total
 * ("-short" reads 7,000.00), so the upload path runs without a real reader.
 */

const PROFILE = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' as const };
const office_ = category(1, 'Office supplies');
const CONNECTED = { plan: 'solo' as const, connected: true };
const KNOWN = '245024664';

const specialRow = (page: import('@playwright/test').Page) => page.getByRole('menuitem', { name: /Allocation number/ });
const openNew = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'New', exact: true }).click();

async function openCheck(page: import('@playwright/test').Page, api: FakeApi) {
  await api.open(page, `/p/${OFFICE_A}/expenses`);
  await openNew(page);
  await specialRow(page).click();
  const drawer = page.getByRole('dialog', { name: 'Check an allocation number' });
  await expect(drawer).toBeVisible();
  return drawer;
}

test('The New row opens Check an allocation number; a typed number answers and Add as expense opens the expense filled', { tag: '@portal.expenses.allocation-check-more' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [PROFILE], categories: [office_], invoicing: 'ready', taxAuthority: CONNECTED });
  let drawer!: ReturnType<typeof page.getByRole>;

  await step('Open New and press Allocation number', async () => {
    drawer = await openCheck(page, api);
  });
  await step('Type the number and press Check', async () => {
    await drawer.getByLabel('Allocation number').fill(KNOWN);
    await drawer.getByRole('button', { name: 'Check' }).click();
    const card = drawer.getByTestId('allocation-check-card');
    await expect(card).toContainText('Acme Digital Ltd.');
    await expect(card).toContainText('516123452');
    await expect(card).toContainText('7,080');
    await expect(drawer.getByTestId('allocation-check-problem')).toHaveCount(0);
  });
  await step('Press Add as expense', async () => {
    await drawer.getByRole('button', { name: 'Add as expense' }).click();
    const expenseDrawer = page.getByRole('dialog', { name: 'Record expense' });
    await expect(expenseDrawer).toBeVisible();
    await expect(expenseDrawer.getByLabel('Amount')).toHaveValue('7080.00');
    await expect(expenseDrawer.getByLabel('Allocation number')).toHaveValue(KNOWN);
    await expect(expenseDrawer.getByLabel('Supplier')).toHaveValue('Acme Digital Ltd.');
  });
});

test('Upload the invoice reads the number, fills the field and runs the check with the scan', { tag: '@portal.expenses.allocation-check-scan' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [PROFILE], categories: [office_], invoicing: 'ready', taxAuthority: CONNECTED, receipts: [] }); // the scan is uploaded to the receipt library
  let drawer!: ReturnType<typeof page.getByRole>;

  await step('Open Check an allocation number', async () => {
    drawer = await openCheck(page, api);
  });
  await step('Press Upload the invoice and choose a PDF', async () => {
    await drawer.getByTestId('allocation-check-file').setInputFiles({ name: `invoice-${KNOWN}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 invoice') });
    await expect(drawer.getByTestId('allocation-check-card')).toContainText('Acme Digital Ltd.');
    await expect(drawer.getByLabel('Allocation number')).toHaveValue(KNOWN);
    const sent = api.last('POST', /^\/v1\/allocation-numbers\/check/)?.body as { expected?: { amountMinor?: string; occurredOn?: string } };
    expect(sent.expected).toMatchObject({ amountMinor: '708000', occurredOn: '2026-09-02' });
  });
});

test('A scan that differs shows what does not match and asks which amount to keep', { tag: '@portal.expenses.allocation-check-mismatch' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [PROFILE], categories: [office_], invoicing: 'ready', taxAuthority: CONNECTED, receipts: [] }); // the scan is uploaded to the receipt library
  let drawer!: ReturnType<typeof page.getByRole>;

  await step('Upload an invoice whose total is lower than the reported one', async () => {
    drawer = await openCheck(page, api);
    await drawer.getByTestId('allocation-check-file').setInputFiles({ name: `invoice-${KNOWN}-short.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 invoice') });
    const mismatch = drawer.getByTestId('allocation-check-mismatch');
    await expect(mismatch).toContainText("Doesn't match: Amount");
    await expect(mismatch).toContainText('7,000');
  });
  await step('Press Add as expense', async () => {
    await drawer.getByRole('button', { name: 'Add as expense' }).click();
    const which = drawer.getByTestId('allocation-check-which');
    await expect(which).toContainText('Which amount?');
    await expect(which.getByRole('button', { name: /From the scan/ })).toBeVisible();
    await expect(which.getByRole('button', { name: /From the Tax Authority/ })).toBeVisible();
  });
  await step('Choose From the scan', async () => {
    await drawer.getByRole('button', { name: /From the scan/ }).click();
    await expect(page.getByRole('dialog', { name: 'Record expense' }).getByLabel('Amount')).toHaveValue('7000.00');
  });
});

test('Not connected, the row opens the Tax Authority step and the expense form has no Fill', { tag: '@portal.expenses.allocation-check-not-connected' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [PROFILE], categories: [office_], invoicing: 'ready', taxAuthority: { plan: 'solo', connected: false } });

  await step('Open New and press Allocation number', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await openNew(page);
    await specialRow(page).click();
    await expect(page.getByRole('dialog').getByText('Tax Authority').first()).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Check an allocation number' })).toHaveCount(0);
  });
  await step('Open Record expense and type nine digits in the allocation number', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: /^(Record|Add) expense$/ }).first().click();
    const drawer = page.getByRole('dialog', { name: 'Record expense' });
    await drawer.getByLabel('Currency').selectOption('ILS');
    await drawer.getByLabel('Allocation number').fill(KNOWN);
    await expect(drawer.getByTestId('allocation-fill')).toHaveCount(0);
  });
});

test('Fill puts the reported supplier, date, amount and VAT into the empty fields', { tag: '@portal.expenses.allocation-fill' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [PROFILE], categories: [office_], invoicing: 'ready', taxAuthority: CONNECTED });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });

  await step('Open Record expense on an ILS expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: /^(Record|Add) expense$/ }).first().click();
    await drawer.getByLabel('Currency').selectOption('ILS');
  });
  await step('Type the number in the allocation number and press Fill', async () => {
    await drawer.getByLabel('Allocation number').fill(KNOWN);
    await drawer.getByTestId('allocation-fill').click();
    await expect(drawer.getByLabel('Amount')).toHaveValue('7080.00');
    await expect(drawer).toContainText('02/09/2026');
    await expect(drawer.getByLabel('Supplier')).toHaveValue('Acme Digital Ltd.');
    await expect(drawer.getByTestId('expense-vat')).toContainText('18');
    expect(api.calls('PATCH', /^\/v1\/expenses\//)).toHaveLength(0);
  });
});

test('A number the Tax Authority does not know says Couldn\'t check, and saving still works', { tag: '@portal.expenses.allocation-couldnt-check' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [PROFILE], categories: [office_], invoicing: 'ready', taxAuthority: CONNECTED });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });

  await step('Open Record expense on an ILS expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: /^(Record|Add) expense$/ }).first().click();
    await drawer.getByLabel('Currency').selectOption('ILS');
  });
  await step('Type 111111111 in the allocation number and press Fill', async () => {
    await drawer.getByLabel('Allocation number').fill('111111111');
    await drawer.getByTestId('allocation-fill').click();
    await expect(drawer.getByTestId('allocation-problem')).toHaveText("Couldn't check");
  });
  await step('Fill in an amount and press Save', async () => {
    await drawer.getByLabel('Amount').fill('120');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/expenses$/)?.body).toMatchObject({ allocationNumber: '111111111' });
  });
});

test('An expense whose kept check differs shows the problem badge in the list', { tag: '@portal.expenses.allocation-list-problem' }, async ({ page, step }) => {
  const differs = { ...expense(1, { amount: '7000.00', currency: 'ILS', title: 'Hosting', vendor: 'Acme Digital Ltd.', occurredOn: '2026-09-02' }), allocationNumber: KNOWN, vat: splitExpenseVat('7000.00', 'ILS', { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 }), allocationCheck: { status: 'mismatch' as const, reason: null, fields: ['amount'], checkedAt: '2026-12-15T09:00:00.000Z' } };
  const fine = { ...expense(2, { amount: '7080.00', currency: 'ILS', title: 'Domain', vendor: 'Acme Digital Ltd.', occurredOn: '2026-09-02' }), allocationNumber: KNOWN, vat: splitExpenseVat('7080.00', 'ILS', { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 }), allocationCheck: { status: 'checked' as const, reason: null, fields: [], checkedAt: '2026-12-15T09:00:00.000Z' } };
  stampAllocationNumber(differs);
  stampAllocationNumber(fine);
  const api = new FakeApi({ profiles: [PROFILE], categories: [office_], expenses: [differs, fine], invoicing: 'ready', taxAuthority: CONNECTED });

  await step('Open Expenses with one expense whose check kept a mismatch and one that checked', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    const row = (text: RegExp) => page.getByTestId('expense-document-row').filter({ hasText: text });
    await expect(row(/Hosting/).getByTestId('expense-allocation-check')).toHaveText("Doesn't match: Amount");
    await expect(row(/Domain/)).toBeVisible();
    await expect(row(/Domain/).getByTestId('expense-allocation-check')).toHaveCount(0);
  });
});
