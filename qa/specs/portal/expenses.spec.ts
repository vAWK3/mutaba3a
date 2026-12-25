import type { Page } from '@playwright/test';
import { test, expect, type Step } from '../../support/qa';
import { OFFICE_A, OFFICE_B, customer, office, type StubProfile } from '../../support/portal';
import { switchLanguage } from '../../support/you';
import { stubBill } from '../../support/billsApi';
import { CREDIT_BILL, CREDIT_PARTY, OTHER_BILL, PROFILE as REVIEW_PROFILE, REVIEW, ReviewApi } from '../../support/reviewApi';
import { ADDRESS as VAT_ADDRESS, PROFILE as VAT_PROFILE, VatAtRiskApi } from '../../support/vatAtRiskApi';
import { FakeApi, STORAGE, apiError, category, ceilingOf, daysAfter, expense, libraryReceipt, project, todayInJerusalem, dmy, type FakeApiSeed } from '../../support/portalApi';
import { pickCategory } from '../../support/categoryPicker';

/**
 * Expenses in the portal (MUT-44): the list, the Record/Edit expense drawer and
 * receipts on a saved expense (start → PUT to the signed bucket URL → complete).
 * The in-memory API (qa/support/portalApi.ts) records every write, and the
 * bucket is stubbed at its real origin, the one the portal's CSP allows.
 */

const C1 = customer(0).id;
const office_ = category(1, 'Office supplies');
const travel = category(2, 'Travel');

/** A business with bills reads Expenses as one list of rows with Add expense; everyone else keeps the table and Record expense. */
const ADD_EXPENSE = /^(Record|Add) expense$/;
const documentRow = (page: Page, text: RegExp) => page.getByTestId('expense-document-row').filter({ hasText: text });

/**
 * Save an expense on `profile` and open its save confirmation (MUT-628, replacing MUT-338's saved notice: the tone of the
 * confirmation is the profile's, BUSINESS without the firm switch plays like PERSONAL, MUT-338 comment 12272).
 */
async function saveExpenseAndOpenMoment(page: Page, step: Step, profile: StubProfile) {
  const api = new FakeApi({ profiles: [profile], clients: 1, categories: [office_] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });

  await step('Open Expenses and add a new expense', async () => {
    await api.open(page, `/p/${profile.id}/expenses`);
    await page.getByRole('button', { name: ADD_EXPENSE }).first().click();
    await expect(drawer).toBeVisible();
  });

  await step('Save it', async () => {
    await drawer.getByLabel('Amount').fill('12.50');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByRole('button', { name: 'Save' }).click();
  });

  const moment = page.getByTestId('save-moment');
  await expect(moment).toBeVisible();
  return { moment, api };
}

async function confirmMoment(page: Page, step: Step) {
  await step('Confirm the save', async () => {
    await expect(page.getByRole('dialog', { name: 'Record expense' })).toHaveCount(0);
  });
}

test('a firm profile’s expense save plays the restrained confirmation, with no sparks', { tag: '@portal.expenses.save-feedback-animation' }, async ({ page, step }) => {
  const { moment } = await saveExpenseAndOpenMoment(page, step, { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' });
  // A profile with firm features on (MUT-300) is restrained
  await expect(moment).toHaveAttribute('data-tone', 'restrained');
  await expect(moment.locator('[data-part="sparks"]')).toBeHidden();
  await confirmMoment(page, step);
});

test('on a business profile without firm features the save confirmation is still playful', { tag: '@portal.expenses.save-feedback-business-playful' }, async ({ page, step }) => {
  const { moment } = await saveExpenseAndOpenMoment(page, step, office(OFFICE_A, 'Nour Studio'));
  // Restrained goes by MUT-300's firm switch, not by the profile type (MUT-338 comment 12272)
  await expect(moment).toHaveAttribute('data-tone', 'playful');
  await confirmMoment(page, step);
});

test('on a personal profile the save confirmation is playful', { tag: '@portal.expenses.save-feedback-personal' }, async ({ page, step }) => {
  const { moment } = await saveExpenseAndOpenMoment(page, step, { ...office(OFFICE_A, 'Personal'), type: 'PERSONAL' });
  await expect(moment).toHaveAttribute('data-tone', 'playful');
  await expect(moment.locator('[data-part="sparks"]')).toBeAttached();
  await confirmMoment(page, step);
});

test('with Reduce Motion on the save confirmation counts down in Undo’s label and plays no motion', { tag: '@portal.expenses.save-feedback-reduced-motion' }, async ({ page, step }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { moment } = await saveExpenseAndOpenMoment(page, step, { ...office(OFFICE_A, 'Personal'), type: 'PERSONAL' });
  await expect(moment.getByTestId('save-moment-undo')).toHaveText(/Undo · [1-6]/);
  await expect(moment.locator('.sm-drain')).toHaveCSS('animation-name', 'none');
  await confirmMoment(page, step);
});

test('Record an expense: the drawer says what is missing, a currency’s own decimals are accepted, and the expense is listed', { tag: '@portal.expenses.create' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, categories: [office_, travel] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });

  const assignCustomer = async () => {
    const toggle = drawer.getByRole('switch', { name: 'Assign to a customer' });
    if ((await toggle.count()) > 0 && !(await toggle.isChecked())) await toggle.click();
  };

  await step('Open Expenses: nothing yet', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(page.getByRole('heading', { name: 'No expenses recorded on this profile yet' })).toBeVisible();
  });

  await step('AC1 (MUT-319): Record expense opens in the profile’s currency, ILS here', async () => {
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(/newExpense=true/);
    await expect(drawer.getByLabel('Currency')).toHaveValue('ILS');
  });

  await step('Save it empty', async () => {
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveValue(dmy(todayInJerusalem()));
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Enter a valid amount')).toBeVisible();
    await expect(drawer.getByText('Required')).toBeVisible();
  });

  await step('12.345 is too precise for ILS, and fine in JOD', async () => {
    await drawer.getByLabel('Amount').fill('12.345');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Enter a valid amount')).toBeVisible();
    await drawer.getByLabel('Currency').selectOption('JOD');
  });

  await step('Add a title, a vendor and Client 1, then save', async () => {
    await drawer.getByLabel('Title').fill('Printer paper');
    await drawer.getByLabel('Supplier').fill('Office Depot');
    await assignCustomer();
    await drawer.getByRole('combobox', { name: 'Customer' }).fill('Client 1');
    await drawer.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The server got the expense once, keyed for a safe retry', async () => {
    const post = api.last('POST', /^\/v1\/expenses$/);
    expect(post?.body).toEqual({ occurredOn: todayInJerusalem(), amount: '12.345', currency: 'JOD', title: 'Printer paper', vendor: 'Office Depot', categoryId: office_.id, customerId: C1 });
    expect(post?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  await step('It is on the list, and the save confirmation has played and left', async () => {
    const row = page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Printer paper/ });
    await expect(row).toContainText('Office supplies');
    await expect(row).toContainText('Client 1');
    await expect(row).toContainText('12.345');
    await expect(page.getByTestId('save-moment')).toHaveCount(0);
  });

  await step('Filter by Travel: nothing matches; Clear filters brings it back', async () => {
    await pickCategory(page.getByLabel('Category'), 'Travel');
    await expect(page.getByText('Nothing matches these filters.')).toBeVisible();
    expect(api.last('GET', /^\/v1\/expenses$/)?.query.get('categoryId')).toBe(travel.id);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Printer paper/ })).toBeVisible();
  });

  const pickClient1AndAddMatter = async (name: string) => {
    await assignCustomer();
    await drawer.getByRole('combobox', { name: 'Customer' }).fill('Client 1');
    await drawer.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await drawer.getByRole('combobox', { name: 'Project' }).fill(name);
    await drawer.getByRole('option', { name: new RegExp(`New project.*${name}`) }).click();
    await expect(drawer.getByRole('combobox', { name: 'Project' })).toHaveValue(name);
  };

  await step('AC2 (MUT-319): Record another, pick Client 1 and Add matter: the matter is made under that client', async () => {
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await expect(drawer.getByLabel('Currency')).toHaveValue('ILS');
    await pickClient1AndAddMatter('Lease dispute');
    expect(api.last('POST', /^\/v1\/projects$/)?.body).toEqual({ customerId: C1, name: 'Lease dispute' });
    await drawer.getByRole('button', { name: 'Cancel' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('AC2 (MUT-319): Change the drawer to EUR first, then Add matter: it takes no currency either', async () => {
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await drawer.getByLabel('Currency').selectOption('EUR');
    await pickClient1AndAddMatter('Appeal');
    expect(api.last('POST', /^\/v1\/projects$/)?.body).toEqual({ customerId: C1, name: 'Appeal' });
    await drawer.getByRole('button', { name: 'Cancel' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('AC3 (MUT-319): Edit the JOD expense: it still shows JOD, not the profile’s ILS', async () => {
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Printer paper/ }).click();
    const edit = page.getByRole('dialog', { name: 'Edit expense' });
    await expect(edit.getByLabel('Amount')).toHaveValue('12.345');
    await expect(edit.getByLabel('Currency')).toHaveValue('JOD');
  });
});

test('An expense\'s receipts read Checking, Blocked or Couldn\'t check instead of Download until each is scanned clean', { tag: '@portal.expenses.receipt-scan-states' }, async ({ page, step }) => {
  const taxi = expense(1, { amount: '45.00', title: 'Taxi to court', categoryId: travel.id });
  const receipt = (n: number, filename: string, scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED') => ({
    id: `00000000-0000-4000-8000-0000000000${n}0`,
    expenseId: taxi.id,
    filename,
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    status: 'READY' as const,
    scanStatus,
    uploadedByUserId: '00000000-0000-4000-8000-000000000001',
    createdAt: '2026-10-03T10:00:00.000Z',
    completedAt: '2026-10-03T10:00:01.000Z',
  });
  taxi.receipts.push(receipt(1, 'clean.pdf', 'CLEAN'), receipt(2, 'waiting.pdf', 'PENDING'), receipt(3, 'bad.pdf', 'INFECTED'), receipt(4, 'odd.pdf', 'FAILED'));
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, categories: [office_, travel], expenses: [taxi] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });

  await step('Open the expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('table', { name: 'Expenses' }).getByRole('button', { name: /Oct 3, 2026/ }).click();
    await expect(drawer).toBeVisible();
  });

  await step('Only the clean receipt has Download; the others say why not', async () => {
    const row = (name: string) => drawer.getByRole('listitem').filter({ hasText: name });
    await expect(row('clean.pdf').getByRole('button', { name: 'Download' })).toBeVisible();
    await expect(row('waiting.pdf')).toContainText('Checking this file…');
    await expect(row('bad.pdf')).toContainText('Blocked: this file may be harmful');
    await expect(row('odd.pdf')).toContainText("We couldn't check this file");
    for (const name of ['waiting.pdf', 'bad.pdf', 'odd.pdf']) await expect(row(name).getByRole('button', { name: 'Download' })).toHaveCount(0);
  });
});

test('Move a receipt to another expense, then back to To review (MUT-1328)', { tag: '@portal.expenses.receipt-refile' }, async ({ page, step }) => {
  const wrong = expense(1, { amount: '45.00', title: 'Taxi to court', categoryId: travel.id });
  const right = expense(2, { amount: '80.00', title: 'Client lunch', categoryId: travel.id, occurredOn: '2026-10-02' });
  const other = expense(3, { amount: '15.00', title: 'Parking', categoryId: travel.id, occurredOn: '2026-10-01' });
  const receiptId = '00000000-0000-4000-8000-000000000a10';
  wrong.receipts.push({ id: receiptId, expenseId: wrong.id, filename: 'lunch-receipt.pdf', mimeType: 'application/pdf', sizeBytes: 2048, status: 'READY', scanStatus: 'CLEAN', uploadedByUserId: '00000000-0000-4000-8000-000000000001', createdAt: '2026-10-03T10:00:00.000Z', completedAt: '2026-10-03T10:00:01.000Z' } as (typeof wrong.receipts)[number]);
  // An empty library turns it on, as the server's RECEIPTS_LIBRARY does: Move needs it.
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [travel], expenses: [wrong, right, other], receipts: [] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });
  const table = page.getByRole('table', { name: 'Expenses' });

  await step('Open the taxi expense; its receipt is there', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await table.getByRole('button', { name: /Oct 3, 2026/ }).click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('lunch-receipt.pdf')).toBeVisible();
  });

  await step('Move lists the other expenses; typing narrows them', async () => {
    await drawer.getByRole('button', { name: 'Move receipt: lunch-receipt.pdf' }).click();
    const menu = drawer.getByRole('menu', { name: 'Move receipt' });
    await expect(menu.getByRole('menuitem', { name: /Client lunch/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Parking/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Taxi to court/ })).toHaveCount(0);
    await menu.getByRole('searchbox', { name: 'Find an expense' }).fill('lunch');
    await expect(menu.getByRole('menuitem', { name: /Parking/ })).toHaveCount(0);
  });

  await step('Pick Client lunch: the receipt leaves the taxi expense', async () => {
    await drawer.getByRole('menu', { name: 'Move receipt' }).getByRole('menuitem', { name: /Client lunch/ }).click();
    await expect(page.getByText('Receipt moved')).toBeVisible();
    expect(api.last('POST', /\/refile$/)?.body).toEqual({ expenseId: right.id });
    await expect(drawer.getByText('lunch-receipt.pdf')).toHaveCount(0);
  });

  await step('Open Client lunch: the receipt is on it', async () => {
    await drawer.getByRole('button', { name: 'Close' }).first().click();
    await expect(drawer).toHaveCount(0);
    await table.getByRole('button', { name: /Oct 2, 2026/ }).click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('lunch-receipt.pdf')).toBeVisible();
  });

  await step('Back to To review: it leaves this expense too', async () => {
    await drawer.getByRole('button', { name: 'Move receipt: lunch-receipt.pdf' }).click();
    await drawer.getByRole('menuitem', { name: 'Back to To review' }).click();
    await expect(drawer.getByText('lunch-receipt.pdf')).toHaveCount(0);
    expect(api.last('POST', /\/refile$/)?.body).toEqual({ expenseId: null });
  });
});

test('Edit an expense: attach a receipt, download and remove it, and save a change at the version read', { tag: '@portal.expenses.edit-receipts' }, async ({ page, step }) => {
  const taxi = expense(1, { amount: '45.00', title: 'Taxi to court', categoryId: travel.id });
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, categories: [office_, travel], expenses: [taxi] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });
  const fileInput = drawer.locator('input[type="file"]');

  await step('Open Expenses and choose the taxi expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('table', { name: 'Expenses' }).getByRole('button', { name: /Oct 3, 2026/ }).click();
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`expense=${taxi.id}`));
    await expect(drawer.getByLabel('Amount')).toHaveValue('45.00');
    await expect(drawer.getByLabel('Title')).toHaveValue('Taxi to court');
    await expect(drawer.getByRole('button', { name: 'Add receipt' })).toBeVisible();
  });

  await step('A text file is refused before anything is sent', async () => {
    await fileInput.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a receipt') });
    await expect(page.getByRole('alert')).toContainText('Receipts must be a PDF, JPEG or PNG file.');
    expect(api.calls('POST', /\/receipts$/)).toHaveLength(0);
  });

  await step('Attach taxi-receipt.pdf', async () => {
    await fileInput.setInputFiles({ name: 'taxi-receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 receipt') });
    await expect(drawer.getByText('taxi-receipt.pdf')).toBeVisible();
    expect(api.last('POST', /\/receipts$/)?.body).toEqual({ filename: 'taxi-receipt.pdf', mimeType: 'application/pdf', sizeBytes: 16 });
    // The row shows as soon as the receipt is created; the bytes go up and the upload is completed after that.
    await expect.poll(() => api.storage.some((r) => r.method === 'PUT' && r.url.startsWith(`${STORAGE}/upload/`))).toBe(true);
    await expect.poll(() => api.calls('POST', /\/complete$/).length).toBe(1);
  });

  await step('Download it: the browser saves it from the signed link', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), drawer.getByRole('button', { name: 'Download' }).click()]);
    expect(download.url()).toBe(`${STORAGE}/taxi-receipt.pdf`);
  });

  await step('Remove it', async () => {
    await drawer.getByRole('listitem').filter({ hasText: 'taxi-receipt.pdf' }).getByRole('button', { name: 'Delete' }).click();
    await expect(drawer.getByText('taxi-receipt.pdf')).toHaveCount(0);
    expect(api.calls('DELETE', /\/receipts\//)).toHaveLength(1);
  });

  await step('Change the title and save', async () => {
    await drawer.getByLabel('Title').fill('Taxi to the district court');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    const patch = api.last('PATCH', /^\/v1\/expenses\//);
    expect(patch?.headers['if-match']).toBe('1');
    expect(patch?.body).toMatchObject({ title: 'Taxi to the district court', categoryId: travel.id, customerId: null });
    // MUT-277: amount and currency travel only when one of them changed; here neither did, so the server keeps both.
    expect(patch?.body).not.toHaveProperty('amount');
    expect(patch?.body).not.toHaveProperty('currency');
    await expect(page.getByRole('table', { name: 'Expenses' })).toContainText('Taxi to the district court');
  });
});

test('Delete an expense after confirming in place, and a stale edit is refused with a message', { tag: '@portal.expenses.delete' }, async ({ page, step }) => {
  const lunch = expense(1, { amount: '80.00', title: 'Client lunch', categoryId: travel.id });
  const parking = expense(2, { amount: '15.00', title: 'Parking', categoryId: travel.id, occurredOn: '2026-10-02' });
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [travel], expenses: [lunch, parking] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });
  const table = page.getByRole('table', { name: 'Expenses' });

  await step('Open the lunch expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await table.getByRole('row', { name: /Client lunch/ }).click();
    await expect(drawer.getByLabel('Title')).toHaveValue('Client lunch');
  });

  await step('Save a change someone else already made: the drawer stays open and says so', async () => {
    api.once('PATCH', /^\/v1\/expenses\//, apiError(409, 'CONFLICT', { reason: 'VERSION_MISMATCH' }));
    await drawer.getByLabel('Amount').fill('85.00');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('alert')).toContainText('This expense changed elsewhere');
    await expect(drawer).toBeVisible();
  });

  // MUT-417: the footer turns into a confirm in place; the browser's own prompt never appears.
  let browserPrompts = 0;
  page.on('dialog', (dialog) => {
    browserPrompts += 1;
    void dialog.dismiss();
  });
  const confirm = drawer.getByRole('group', { name: /^Delete “Client lunch” \(.*80\.00\)\? This can't be undone\.$/ });

  await step('Choose Delete, then Cancel: the footer asked in place, naming the lunch, and nothing is deleted', async () => {
    await drawer.getByRole('button', { name: 'Delete' }).click();
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Delete' })).toBeFocused();
    expect(api.calls('DELETE', /^\/v1\/expenses\//)).toHaveLength(0);
  });

  await step('Choose Delete and confirm it', async () => {
    await drawer.getByRole('button', { name: 'Delete' }).click();
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.calls('DELETE', new RegExp(`^/v1/expenses/${lunch.id}$`))).toHaveLength(1);
    expect(browserPrompts).toBe(0);
  });

  await step('Only Parking is left', async () => {
    await expect(table.getByRole('row', { name: /Client lunch/ })).toHaveCount(0);
    await expect(table.getByRole('row', { name: /Parking/ })).toBeVisible();
  });
});

test('An expense saved outside the current filter says so, and Show starts the list at it', { tag: '@portal.expenses.saved-show' }, async ({ page, step }) => {
  const parking = expense(1, { amount: '15.00', title: 'Parking', categoryId: travel.id });
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [office_, travel], expenses: [parking] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  const notice = page.getByRole('status').filter({ hasText: 'Expense saved' });
  const table = page.getByRole('table', { name: 'Expenses' });

  await step('Open Expenses filtered to Travel', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?categoryId=${travel.id}`);
    await expect(table.getByRole('row', { name: /Parking/ })).toBeVisible();
  });

  await step('Record a toner expense under Office supplies', async () => {
    await page.getByRole('button', { name: 'Record expense' }).click();
    await drawer.getByLabel('Amount').fill('20.00');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByLabel('Title').fill('Toner');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The Travel list cannot show it, so a notice says it was saved', async () => {
    await expect(notice).toBeVisible();
    await expect(table.getByRole('row', { name: /Toner/ })).toHaveCount(0);
  });

  await step('Choose Show: the list starts at the toner expense', async () => {
    await notice.getByRole('button', { name: 'Show' }).click();
    const saved = api.last('POST', /^\/v1\/expenses$/);
    expect(saved).toBeDefined();
    await expect(page).toHaveURL(/anchor=/);
    await expect(page.getByText('Showing from a saved entry').locator('..')).toBeFocused();
    await expect(table.getByRole('row', { name: /Toner/ })).toBeVisible();
    expect(api.last('GET', /^\/v1\/expenses$/)?.query.get('anchor')).toMatch(/^[0-9a-f-]{36}$/);
  });

  await step('Show latest drops the anchor', async () => {
    await page.getByRole('button', { name: 'Show latest' }).click();
    await expect(page).not.toHaveURL(/anchor=/);
    await expect(page.getByText('Showing from a saved entry')).toHaveCount(0);
  });

  await step('An old link anchored on an expense that is gone opens the plain list', async () => {
    api.once('GET', /^\/v1\/expenses$/, apiError(404, 'NOT_FOUND', { reason: 'ANCHOR_NOT_FOUND' }));
    await page.goto(`/p/${OFFICE_A}/expenses?anchor=${expense(99, { amount: '1.00' }).id}`);
    await expect(page).not.toHaveURL(/anchor=/);
    await expect(table.getByRole('row', { name: /Parking/ })).toBeVisible();
    await expect(page.getByText('Showing from a saved entry')).toHaveCount(0);
  });
});

test('An expense changed on another device: Save is refused, the drawer shows the latest version, and saving again works', { tag: '@portal.expenses.edit-conflict' }, async ({ page, step }) => {
  const lunch = expense(1, { amount: '80.00', title: 'Client lunch', categoryId: travel.id });
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [travel], expenses: [lunch] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });

  await step('Open the lunch expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Client lunch/ }).click();
    await expect(drawer.getByLabel('Amount')).toHaveValue('80.00');
  });

  await step('Meanwhile the phone app changes the amount to 90.00', async () => {
    lunch.amount = '90.00';
    lunch.version = 2;
  });

  await step('Change the title here and save: refused, and the drawer now shows 90.00', async () => {
    await drawer.getByLabel('Title').fill('Client lunch, Ramallah');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('alert')).toContainText('This expense changed elsewhere — showing the latest version');
    await expect(drawer.getByLabel('Amount')).toHaveValue('90.00');
  });

  await step('Save again: it goes through at the latest version', async () => {
    await drawer.getByLabel('Title').fill('Client lunch, Ramallah');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('PATCH', /^\/v1\/expenses\//)?.headers['if-match']).toBe('2');
  });
});

test('An expense’s currency is changed in its edit drawer: ILS → USD saves 86.40 USD, a JOD 3-decimal amount is refused in USD, a stale version is refused (MUT-277)', { tag: '@portal.expenses.edit-currency' }, async ({ page, step }) => {
  const hosting = expense(1, { amount: '86.40', currency: 'ILS', title: 'Hosting', categoryId: travel.id });
  const visa = expense(2, { amount: '12.345', currency: 'JOD', title: 'Visa fee', categoryId: travel.id });
  const taxi = expense(3, { amount: '40.00', currency: 'ILS', title: 'Taxi', categoryId: travel.id });
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [travel], expenses: [hosting, visa, taxi] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });
  const table = page.getByRole('table', { name: 'Expenses' });

  await step('Open Hosting (86.40 ILS), switch Currency to USD and save', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await table.getByRole('row', { name: /Hosting/ }).click();
    await expect(drawer.getByLabel('Amount')).toHaveValue('86.40');
    await drawer.getByLabel('Currency').selectOption('USD');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    const patch = api.last('PATCH', /^\/v1\/expenses\//);
    expect(patch?.body).toMatchObject({ amount: '86.40', currency: 'USD' });
    expect(patch?.headers['if-match']).toBe('1');
    await expect(table.getByRole('row', { name: /Hosting/ })).toContainText('$');
  });

  await step('Open Visa fee (12.345 JOD), switch to USD and save: refused at the amount, nothing sent', async () => {
    const before = api.calls('PATCH', /^\/v1\/expenses\//).length;
    await table.getByRole('row', { name: /Visa fee/ }).click();
    await expect(drawer.getByLabel('Amount')).toHaveValue('12.345');
    await drawer.getByLabel('Currency').selectOption('USD');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Enter a valid amount')).toBeVisible();
    await expect(drawer.getByLabel('Amount')).toHaveValue('12.345');
    expect(api.calls('PATCH', /^\/v1\/expenses\//)).toHaveLength(before);
    await drawer.getByRole('button', { name: 'Cancel' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('Open Taxi; meanwhile it changes elsewhere; switch its currency and save: refused', async () => {
    await table.getByRole('row', { name: /Taxi/ }).click();
    await expect(drawer.getByLabel('Amount')).toHaveValue('40.00');
    taxi.version = 2;
    await drawer.getByLabel('Currency').selectOption('EUR');
    await drawer.getByRole('button', { name: 'Save' }).click();
    // MUT-277: a bar in the drawer above Cancel and Save, not a toast over them
    const bar = drawer.getByRole('alert');
    await expect(bar).toContainText('This expense changed elsewhere — showing the latest version');
    await expect(drawer).toBeVisible();
    const barBox = await bar.boundingBox();
    const cancelBox = await drawer.getByRole('button', { name: 'Cancel' }).boundingBox();
    expect(barBox && cancelBox && barBox.y + barBox.height <= cancelBox.y).toBe(true);
    await expect(page.locator('.hp-toast')).toHaveCount(0);
  });
});

test('An expense may be dated ahead up to ten years; the server’s ten-year refusal is said at the date (MUT-392)', { tag: '@portal.expenses.date-too-far' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, categories: [office_] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  const ahead = daysAfter(todayInJerusalem(), 3);

  await step('Open Expenses and choose Record expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveAttribute('max', ceilingOf(todayInJerusalem()));
  });

  await step('Type 40, pick Office supplies, set the date 3 days ahead and save', async () => {
    await drawer.getByLabel('Amount').fill('40');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill(ahead);
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/expenses$/)?.body).toMatchObject({ occurredOn: ahead, categoryId: office_.id });
  });

  await step('Record another dated 2040-01-01 while the server refuses it as more than ten years ahead', async () => {
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await drawer.getByLabel('Amount').fill('40');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill('2040-01-01');
    api.once('POST', /^\/v1\/expenses$/, apiError(422, 'VALIDATION_FAILED', { reason: 'DATE_INVALID', field: 'occurredOn', bound: 'future' }));
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText("The date can't be more than ten years ahead")).toBeVisible();
    await expect(drawer).toBeVisible();
  });
});

test('An expense’s date is changed in the edit drawer and the list shows the new day (MUT-224 regression)', { tag: '@portal.expenses.redate-expense' }, async ({ page, step }) => {
  const taxi = expense(61, { amount: '45.00', title: 'Taxi to court', occurredOn: '2026-10-03', categoryId: travel.id });
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, categories: [office_, travel], expenses: [taxi] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });

  await step('Open Expenses and choose the expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('table', { name: 'Expenses' }).getByRole('button', { name: /Oct 3, 2026/ }).click();
    await expect(drawer).toBeVisible();
  });

  await step('Change only its date and save', async () => {
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill('2026-09-28');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The server got the new date with If-Match, and the row shows it', async () => {
    const patch = api.last('PATCH', /^\/v1\/expenses\//);
    expect(patch?.headers['if-match']).toBe('1');
    expect(patch?.body).toMatchObject({ occurredOn: '2026-09-28' });
    await expect(page.getByRole('table', { name: 'Expenses' })).toContainText('Sep 28, 2026');
  });
});


test('An expense saved with a category, a client and a matter shows all three in its drawer (MUT-384)', { tag: '@portal.expenses.expense-category-client-matter' }, async ({ page, step }) => {
  // As the phone saves it (MUT-384 AC2b): categoryId, customerId and projectId together, on a firm's business profile
  const matter = project(1, C1, 'Haddad v. Levi');
  const filing = expense(1, { amount: '120.00', title: 'Court filing fee', categoryId: travel.id, customerId: C1, projectId: matter.id });
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' }], clients: 2, projects: [matter], categories: [office_, travel], expenses: [filing] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });

  await step('Open the expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await documentRow(page, /Court filing fee/).click();
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`expense=${filing.id}`));
  });

  await step('The drawer shows category, client and matter', async () => {
    await expect(drawer.getByRole('combobox', { name: /^Category/ })).toHaveValue('Travel');
    await expect(drawer.getByRole('combobox', { name: 'Customer' })).toHaveValue('Client 1');
    await expect(drawer.getByRole('combobox', { name: 'Project' })).toHaveValue('Haddad v. Levi');
  });
});

test('The vendor field suggests saved vendors: a new one is kept as typed, and picking one prefills its last category', { tag: '@portal.expenses.vendor-typeahead' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [office_, travel] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  const vendor = drawer.getByLabel('Supplier');

  await step('Record an expense at a new vendor, Yellow Cab, under Travel', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await drawer.getByLabel('Amount').fill('45');
    await pickCategory(drawer.getByLabel('Category'), 'Travel');
    await vendor.fill('Yellow Cab');
    await expect(drawer.getByRole('option', { name: /New supplier.*Yellow Cab/ })).toBeVisible();
    await vendor.press('Enter');
    await expect(vendor).toHaveValue('Yellow Cab');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('Record another and type "yel": Yellow Cab is suggested', async () => {
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await drawer.getByLabel('Amount').fill('30');
    await vendor.fill('yel');
    await expect(drawer.getByRole('option', { name: 'Yellow Cab', exact: true })).toBeVisible();
    // The box asks once typing pauses (the recent list may show it first).
    await expect.poll(() => api.last('GET', /^\/v1\/vendors$/)?.query.get('q')).toBe('yel');
  });

  await step('Pick it: Vendor is filled and Category prefilled with Travel', async () => {
    await drawer.getByRole('option', { name: 'Yellow Cab', exact: true }).click();
    await expect(vendor).toHaveValue('Yellow Cab');
    await expect(drawer.getByLabel('Category')).toHaveValue(travel.name);
  });

  await step('Save: the server gets the vendor and its category', async () => {
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/expenses$/)?.body).toMatchObject({ amount: '30', vendor: 'Yellow Cab', categoryId: travel.id });
  });
});

test('The Record expense drawer offers vendor chips with usual amounts: a click fills what is empty, the lit chip undoes it (MUT-1031)', { tag: '@portal.expenses.vendor-suggestions' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [office_, travel],
    vendors: [
      { name: 'Bezeq', categoryId: office_.id, currency: 'ILS', usual: { amount: '119.90', currency: 'ILS' } },
      { name: 'Pango', categoryId: travel.id },
      { name: 'Aroma', categoryId: office_.id, currency: 'ILS', usual: { amount: '18.00', currency: 'ILS' } },
    ],
  });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  const chips = drawer.getByRole('group', { name: 'Suggestions' });
  const aroma = chips.getByRole('button', { name: /^Aroma/ });

  await step('Open Record expense with three saved vendors', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await expect(drawer).toBeVisible();
  });

  await step('Read the chips under Vendor: three, the usual amount on the vendors that have one', async () => {
    await expect(chips.getByRole('button')).toHaveCount(3);
    await expect(aroma).toContainText('18.00');
    await expect(chips.getByRole('button', { name: 'Pango' })).toBeVisible();
    const call = api.calls('GET', /^\/v1\/vendors$/).find((r) => r.query.get('limit') === '3');
    expect(call?.query.get('on')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  await step('Click the first chip: Vendor, Category, Currency and Amount fill, and the chip is pressed', async () => {
    await aroma.click();
    await expect(drawer.getByLabel('Supplier')).toHaveValue('Aroma');
    await expect(drawer.getByLabel('Category')).toHaveValue(office_.name);
    await expect(drawer.getByLabel('Currency')).toHaveValue('ILS');
    await expect(drawer.getByLabel('Amount')).toHaveValue('18.00');
    await expect(aroma).toHaveAttribute('aria-pressed', 'true');
  });

  await step('Click the lit chip: exactly those fields go back', async () => {
    await aroma.click();
    await expect(drawer.getByLabel('Supplier')).toHaveValue('');
    await expect(drawer.getByLabel('Amount')).toHaveValue('');
    await expect(drawer.getByLabel('Category')).toHaveValue('');
    await expect(aroma).toHaveAttribute('aria-pressed', 'false');
  });

  await step('Click it once more and save: the server gets the vendor, its category and the usual amount', async () => {
    await aroma.click();
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/expenses$/)?.body).toMatchObject({ amount: '18.00', currency: 'ILS', vendor: 'Aroma', categoryId: office_.id });
  });
});

/**
 * MUT-464: a seeded category is named in the language the portal shows (the server reads Accept-Language), and a
 * switch refetches the names; a category a person named keeps its name in both.
 */
const seededRent = category(3, 'Office Rent', { presetKey: 'office_rent', ar: 'إيجار المكتب' });
const studioRent = category(4, 'Studio rent');
const rentExpenses = () => [expense(1, { amount: '800.00', title: 'October rent', categoryId: seededRent.id }), expense(2, { amount: '300.00', title: 'Studio', categoryId: studioRent.id })];
const rowOf = (page: Page, title: string) => page.getByRole('table').getByRole('row', { name: new RegExp(title) });
const lastCategoriesLanguage = (api: FakeApi) => api.last('GET', /^\/v1\/expense-categories$/)?.headers['accept-language'];

test('A seeded category is named in the portal’s language, and switching renames it (MUT-464)', { tag: '@portal.expenses.categories-follow-language' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [seededRent, studioRent], expenses: rentExpenses() });

  await step('Open Expenses in Arabic: the rent row names its category إيجار المكتب', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`, 'ar');
    await expect(rowOf(page, 'October rent')).toContainText('إيجار المكتب');
    expect(lastCategoriesLanguage(api)).toBe('ar');
  });

  await switchLanguage(page, step, 'EN', 'ltr');

  await step('The categories are asked for again in English: the row now says Office Rent', async () => {
    await expect(rowOf(page, 'October rent')).toContainText('Office Rent');
    expect(lastCategoriesLanguage(api)).toBe('en');
  });
});

test('A category a person named keeps that name in both languages (MUT-464)', { tag: '@portal.expenses.renamed-category-keeps-name' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [seededRent, studioRent], expenses: rentExpenses() });

  await step('Open Expenses in English: Studio rent and Office Rent', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`, 'en');
    await expect(rowOf(page, 'Studio')).toContainText('Studio rent');
    await expect(rowOf(page, 'October rent')).toContainText('Office Rent');
  });

  await switchLanguage(page, step, 'عربي', 'rtl');

  await step('In Arabic the seeded one is إيجار المكتب; the named one is still Studio rent', async () => {
    await expect(rowOf(page, 'October rent')).toContainText('إيجار المكتب');
    await expect(rowOf(page, 'Studio')).toContainText('Studio rent');
    expect(lastCategoriesLanguage(api)).toBe('ar');
  });
});


test('Record an expense with receipts: they upload once it is saved, and a failed one stays to upload again', { tag: '@portal.expenses.create-with-receipt' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, categories: [office_, travel] });
  const create = page.getByRole('dialog', { name: 'Record expense' });
  const edit = page.getByRole('dialog', { name: 'Edit expense' });
  const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 receipt') });

  await step('Open Expenses and choose Record expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await expect(create).toBeVisible();
    await expect(create.getByRole('button', { name: 'Add receipt' })).toBeVisible();
  });

  await step('A text file is refused before anything is sent', async () => {
    await create.locator('input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a receipt') });
    await expect(page.getByRole('alert')).toContainText('Receipts must be a PDF, JPEG or PNG file.');
    expect(api.calls('POST', /\/receipts$/)).toHaveLength(0);
  });

  await step('Add a PDF and a JPEG, then remove the JPEG', async () => {
    await create.locator('input[type="file"]').setInputFiles([pdf('taxi-receipt.pdf'), { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('jpeg') }]);
    await expect(create.getByText('taxi-receipt.pdf')).toBeVisible();
    await expect(create.getByText("They're added when you save.")).toBeVisible();
    await create.getByRole('listitem').filter({ hasText: 'photo.jpg' }).getByRole('button', { name: 'Remove' }).click();
    await expect(create.getByText('photo.jpg')).toHaveCount(0);
  });

  await step('Save: the expense is created once, then the PDF uploads to it and the drawer closes', async () => {
    await create.getByLabel('Amount').fill('45.00');
    await pickCategory(create.getByLabel('Category'), 'Travel');
    await create.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(api.calls('POST', /^\/v1\/expenses$/)).toHaveLength(1);
    expect(api.last('POST', /\/receipts$/)?.body).toEqual({ filename: 'taxi-receipt.pdf', mimeType: 'application/pdf', sizeBytes: 16 });
    expect(api.storage.some((r) => r.method === 'PUT' && r.url.startsWith(`${STORAGE}/upload/`))).toBe(true);
    expect(api.calls('POST', /\/complete$/)).toHaveLength(1);
  });

  await step('Reopen it: the PDF is under Receipts', async () => {
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /45\.00/ }).click();
    await expect(edit.getByRole('listitem').filter({ hasText: 'taxi-receipt.pdf' }).getByRole('button', { name: 'Download' })).toBeVisible();
    await edit.getByRole('button', { name: 'Cancel' }).click();
    await expect(edit).toHaveCount(0);
  });

  await step('Record another with a receipt whose upload fails: it stays open on the new expense', async () => {
    // The bucket refuses the next PUT once (page routes win over the API's context route), then serves as usual.
    let refused = false;
    await page.route(`${STORAGE}/upload/**`, (route) => {
      if (!refused && route.request().method() === 'PUT') {
        refused = true;
        return route.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await create.locator('input[type="file"]').setInputFiles(pdf('hotel.pdf'));
    await create.getByLabel('Amount').fill('300.00');
    await pickCategory(create.getByLabel('Category'), 'Travel');
    await create.getByRole('button', { name: 'Save' }).click();
    await expect(edit).toBeVisible();
    await expect(edit.getByText("Couldn't upload the receipt. Try again.")).toBeVisible();
    await expect(page).toHaveURL(/[?&]expense=/);
    expect(api.calls('POST', /^\/v1\/expenses$/)).toHaveLength(2);
  });

  await step('Upload again lands it', async () => {
    await edit.getByRole('button', { name: 'Upload again' }).click();
    await expect(edit.getByRole('listitem').filter({ hasText: 'hotel.pdf' }).getByRole('button', { name: 'Download' })).toBeVisible();
    await expect(edit.getByText("Couldn't upload the receipt. Try again.")).toHaveCount(0);
    await edit.getByRole('button', { name: 'Cancel' }).click();
    await expect(edit).toHaveCount(0);
  });

  await step('Pick 11 receipts: the 11th is named and not added, and Add receipt turns off', async () => {
    const receiptsBefore = api.calls('POST', /\/receipts$/).length;
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await create.locator('input[type="file"]').setInputFiles(Array.from({ length: 11 }, (_, i) => pdf(`r${i + 1}.pdf`)));
    // The name is isolated (FSI…PDI) inside the sentence, so it is matched on its own.
    await expect(page.getByRole('alert')).toContainText('An expense holds at most 10 receipts. Not added:');
    await expect(page.getByRole('alert')).toContainText('r11.pdf');
    await expect(create.getByRole('listitem')).toHaveCount(10);
    await expect(create.getByText('r11.pdf')).toHaveCount(0);
    await expect(create.getByRole('button', { name: 'Add receipt' })).toBeDisabled();
    await create.getByRole('button', { name: 'Cancel' }).click();
    await expect(create).toHaveCount(0);
    expect(api.calls('POST', /\/receipts$/)).toHaveLength(receiptsBefore);
  });
});

test('In Arabic the new-expense drawer offers إضافة إيصال, right to left, with a picked file kept in its own order', { tag: '@portal.expenses.create-with-receipt-arabic' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, categories: [office_, travel] });
  const create = page.getByRole('dialog', { name: 'تسجيل مصروف' });

  await step('Open Expenses in Arabic and choose تسجيل مصروف', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`, 'ar');
    await page.getByRole('button', { name: 'تسجيل مصروف' }).first().click();
    await expect(create).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await expect(create.getByText('الإيصالات', { exact: true })).toBeVisible();
    await expect(create.getByRole('button', { name: 'إضافة إيصال' })).toBeVisible();
  });

  await step('A text file is refused in Arabic', async () => {
    await create.locator('input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a receipt') });
    await expect(page.getByRole('alert')).toContainText('يجب أن يكون الإيصال بصيغة PDF أو JPEG أو PNG.');
  });

  await step('Pick taxi-receipt.pdf: it is listed with إزالة and تُضاف عند الحفظ.', async () => {
    await create.locator('input[type="file"]').setInputFiles({ name: 'taxi-receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 receipt') });
    const row = create.getByRole('listitem').filter({ hasText: 'taxi-receipt.pdf' });
    await expect(row.locator('bdi')).toHaveText('taxi-receipt.pdf');
    await expect(row.getByRole('button', { name: 'إزالة' })).toBeVisible();
    await expect(create.getByText('تُضاف عند الحفظ.')).toBeVisible();
    expect(api.calls('POST', /\/receipts$/)).toHaveLength(0);
  });
});

test('A firm records an expense with VAT: Standard 17 % on 117 previews and saves net 100.00 and VAT 17.00 (MUT-302)', { tag: '@portal.expenses.vat' }, async ({ page, step }) => {
  // Saved before MUT-302: the API answers vat null for it.
  const old = expense(1, { amount: '80.00', title: 'Old printer ink', categoryId: office_.id, occurredOn: '2026-09-15' });
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' }], categories: [office_, travel], expenses: [old] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  const vat = drawer.getByTestId('expense-vat');

  await step('AC2: an expense saved before VAT existed opens reading "No VAT recorded"', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await documentRow(page, /Old printer ink/).click();
    const edit = page.getByRole('dialog', { name: 'Edit expense' });
    await expect(edit.getByTestId('expense-vat-summary')).toHaveText('No VAT recorded');
    await edit.getByRole('button', { name: 'Cancel' }).click();
    await expect(edit).toHaveCount(0);
  });

  await step('Open Record expense on a firm profile: the VAT row reads "No VAT recorded"', async () => {
    await page.getByRole('button', { name: ADD_EXPENSE }).first().click();
    await drawer.getByLabel('Amount').fill('117');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await expect(vat.getByTestId('expense-vat-summary')).toHaveText('No VAT recorded');
  });

  await step('Open VAT, choose Standard and type 17: net 100.00 and VAT 17.00 show', async () => {
    await vat.getByRole('button', { name: /VAT/ }).click();
    await vat.getByLabel('Treatment').selectOption('STANDARD_RATED');
    await vat.getByLabel('Rate').fill('17');
    await expect(vat.getByTestId('expense-vat-split')).toContainText('100.00');
    await expect(vat.getByTestId('expense-vat-split')).toContainText('17.00');
  });

  await step('Save: the server gets the treatment and rate, never net or VAT', async () => {
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/expenses$/)?.body).toMatchObject({ amount: '117', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 } });
  });

  await step('Reopen it: the row reads VAT 17% with 17.00, and net 100.00 when opened', async () => {
    await documentRow(page, /117/).click();
    const edit = page.getByRole('dialog', { name: 'Edit expense' }).getByTestId('expense-vat');
    await expect(edit.getByTestId('expense-vat-summary')).toContainText('VAT 17%');
    await expect(edit.getByTestId('expense-vat-summary')).toContainText('17.00');
    await edit.getByRole('button', { name: /VAT/ }).click();
    await expect(edit.getByTestId('expense-vat-split')).toContainText('100.00');
  });
});

test('A firm\'s ₪5,000+ ILS expense with VAT and no allocation number is flagged; adding the number clears it (MUT-557)', { tag: '@portal.expenses.allocation-number' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' }], categories: [office_, travel] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  const row = documentRow(page, /7,080/);

  await step('Record an ILS expense of 7,080 with Standard VAT at 18 %', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: ADD_EXPENSE }).first().click();
    await drawer.getByLabel('Currency').selectOption('ILS');
    await drawer.getByLabel('Amount').fill('7080');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    const vat = drawer.getByTestId('expense-vat');
    await vat.getByRole('button', { name: /VAT/ }).click();
    await vat.getByLabel('Treatment').selectOption('STANDARD_RATED');
    await vat.getByLabel('Rate').fill('18');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The list marks it "No allocation number"', async () => {
    await expect(row.getByTestId('expense-allocation-missing')).toHaveText('No allocation number');
  });

  const edit = page.getByRole('dialog', { name: 'Edit expense' });
  await step('Eight digits stop at the field, and nothing is sent', async () => {
    await row.click();
    await edit.getByLabel('Allocation number').fill('30451287');
    const patches = api.calls('PATCH', /^\/v1\/expenses\//).length;
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit.getByText('An allocation number is 9 digits.')).toBeVisible();
    expect(api.calls('PATCH', /^\/v1\/expenses\//).length).toBe(patches);
  });

  await step('Type 304-512-876 and save: the server gets the nine digits and the mark is gone', async () => {
    await edit.getByLabel('Allocation number').fill('304-512-876');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit).toHaveCount(0);
    expect(api.last('PATCH', /^\/v1\/expenses\//)?.body).toMatchObject({ allocationNumber: '304512876' });
    await expect(row.getByTestId('expense-allocation-missing')).toHaveCount(0);
  });
});

test('A personal profile has no VAT row on its expense form (MUT-302 AC3; the row follows the profile type since MUT-960)', { tag: '@portal.expenses.vat-none-personal' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), type: 'PERSONAL' }], categories: [office_, travel] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });

  await step('Open Record expense on a personal profile', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await expect(drawer.getByLabel('Amount')).toBeVisible();
  });

  await step('There is no VAT row, and a save sends no vat', async () => {
    await expect(drawer.getByTestId('expense-vat')).toHaveCount(0);
    await drawer.getByLabel('Amount').fill('50');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/expenses$/)?.body).not.toHaveProperty('vat');
  });
});

test('On a firm, picking a vendor fills its last currency and VAT; a typed amount keeps its currency (MUT-303)', { tag: '@portal.expenses.vendor-defaults' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' }], categories: [office_, travel] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  const vat = drawer.getByTestId('expense-vat');
  const pick = async (name: string) => {
    await drawer.getByLabel('Supplier').fill(name.slice(0, 4));
    await page.getByRole('option', { name }).click();
  };

  await step('Save an expense from Bezeq in EUR at Standard 16 %', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: ADD_EXPENSE }).first().click();
    await drawer.getByLabel('Supplier').fill('Bezeq');
    await drawer.getByLabel(/^Currency/).selectOption('EUR');
    await drawer.getByLabel('Amount').fill('116');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await vat.getByRole('button', { name: /VAT/ }).click();
    await vat.getByLabel('Treatment').selectOption('STANDARD_RATED');
    await vat.getByLabel('Rate').fill('16');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('Record another and pick Bezeq first: EUR and VAT 16% fill', async () => {
    await page.getByRole('button', { name: ADD_EXPENSE }).first().click();
    await pick('Bezeq');
    await expect(drawer.getByLabel(/^Currency/)).toHaveValue('EUR');
    await expect(vat.getByTestId('expense-vat-summary')).toContainText('VAT 16%');
  });

  await step('Save it: the server gets EUR and the 16 % rate', async () => {
    await drawer.getByLabel('Amount').fill('58');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/expenses$/)?.body).toMatchObject({ currency: 'EUR', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1600 } });
  });

  await step('With an amount typed first, picking Bezeq keeps the currency and fills only the VAT', async () => {
    await page.getByRole('button', { name: ADD_EXPENSE }).first().click();
    await drawer.getByLabel('Amount').click(); // the fixture chooses Type it when the ways step blocks it
    const before = await drawer.getByLabel(/^Currency/).inputValue();
    await drawer.getByLabel('Amount').fill('20');
    await pick('Bezeq');
    await expect(vat.getByTestId('expense-vat-summary')).toContainText('VAT 16%');
    await expect(drawer.getByLabel(/^Currency/)).toHaveValue(before);
  });
});

/** MUT-589: Nour's expense on Nour Studio; Cedar Consulting takes it, Olive Translations is read-only. */
const OFFICE_C = '33333333-3333-4333-8333-333333333333';
function moveExpenseWorld(opts: { profiles?: StubProfile[] } = {}) {
  const lapsed = { state: 'READ_ONLY' as const, source: 'TRIAL' as const, tier: 'SOLO' as const, until: null };
  const hobby = category(3, 'Hobby');
  const lunch = { ...expense(1, { amount: '117.00', title: 'Laptop stand', vendor: 'Office Depot', occurredOn: '2026-11-02', categoryId: hobby.id, customerId: C1 }), profileId: OFFICE_A };
  return {
    lunch,
    api: new FakeApi({
      profiles: opts.profiles ?? [office(OFFICE_A, 'Nour Studio'), office(OFFICE_B, 'Cedar Consulting'), { ...office(OFFICE_C, 'Olive Translations'), billing: lapsed }],
      billingStanding: 'open',
      clients: 1,
      categories: [office_, hobby],
      expenses: [lunch],
      expenseMoveChanges: [
        { field: 'category', from: 'Hobby', to: 'Other' },
        { field: 'client', from: 'Nour Legal', to: null },
      ],
    }),
  };
}

test('Move a saved expense to another profile from its drawer; the confirm step lists what changes', { tag: '@portal.expenses.move-expense' }, async ({ page, step }) => {
  const { api, lunch } = moveExpenseWorld();
  const BASE = `/p/${OFFICE_A}/expenses`;
  const dialog = page.getByRole('dialog', { name: 'Move expense' });

  await step('Open the Laptop stand expense on Nour Studio and press Move beside Delete', async () => {
    await api.open(page, `${BASE}?expense=${lunch.id}`);
    const drawer = page.getByRole('dialog', { name: 'Edit expense' });
    await expect(drawer.getByRole('button', { name: 'Delete' })).toBeVisible();
    await drawer.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
  });

  await step('Choose Cedar Consulting and read what changes there', async () => {
    await dialog.getByRole('radio', { name: /Cedar Consulting/ }).click();
    await expect(dialog.getByText('What changes on Cedar Consulting')).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveText([/Category\s*Other\s*was Hobby/, /Client\s*Removed\s*was Nour Legal/]);
    expect(api.last('GET', /^\/v1\/expenses\/[^/]+\/move-preview$/)?.query.get('profileId')).toBe(OFFICE_B);
  });

  await step('Press Move to Cedar Consulting: the expense leaves Nour Studio and the toast names Cedar Consulting', async () => {
    await dialog.getByRole('button', { name: 'Move to Cedar Consulting' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Moved to Cedar Consulting')).toBeVisible();
    const move = api.last('POST', /^\/v1\/expenses\/[^/]+\/move$/);
    expect(move?.body).toEqual({ profileId: OFFICE_B, expectedVersion: 1 });
    expect(move?.headers['idempotency-key']).toBeTruthy();
    await expect(page.getByRole('row', { name: /Laptop stand/ })).toHaveCount(0);
  });

  await step('Open on the toast shows the expense on Cedar Consulting', async () => {
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/expenses\\?expense=${lunch.id}$`));
    await expect(page.getByRole('dialog', { name: 'Edit expense' })).toBeVisible();
  });
});

test('A read-only profile can\'t take the expense; a non-owner, or a person with one profile, sees no Move', { tag: '@portal.expenses.move-expense-refused' }, async ({ page, step }) => {
  await step('Open Move: Olive Translations is listed read-only and can\'t be chosen; nothing is sent', async () => {
    const { api, lunch } = moveExpenseWorld();
    await api.open(page, `/p/${OFFICE_A}/expenses?moveExpense=${lunch.id}`);
    const dialog = page.getByRole('dialog', { name: 'Move expense' });
    const olive = dialog.getByRole('radio', { name: /Olive Translations/ });
    await expect(olive).toHaveAttribute('aria-disabled', 'true');
    await expect(olive).toContainText("Read-only until it's paid");
    await olive.scrollIntoViewIfNeeded();
    await olive.click({ force: true });
    await expect(olive).toHaveAttribute('aria-checked', 'false');
    expect(api.calls('GET', /^\/v1\/expenses\/[^/]+\/move-preview$/)).toHaveLength(0);
  });

  await step('On a firm Nour belongs to but doesn\'t own, the expense drawer has Delete and no Move, and ?moveExpense opens nothing', async () => {
    const { api, lunch } = moveExpenseWorld({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), owned: false }, office(OFFICE_B, 'Cedar Consulting')] });
    await api.open(page, `/p/${OFFICE_A}/expenses?expense=${lunch.id}`);
    const drawer = page.getByRole('dialog', { name: 'Edit expense' });
    await expect(drawer.getByRole('button', { name: 'Delete' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Move', exact: true })).toHaveCount(0);
    await page.goto(`/p/${OFFICE_A}/expenses?moveExpense=${lunch.id}`);
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Move expense' })).toHaveCount(0);
    expect(api.calls('GET', /^\/v1\/expenses\/[^/]+\/move-preview$/)).toHaveLength(0);
  });

  await step('On a person\'s only profile the expense drawer has Delete and no Move', async () => {
    const { api, lunch } = moveExpenseWorld({ profiles: [office(OFFICE_A, 'Nour Studio')] });
    await api.open(page, `/p/${OFFICE_A}/expenses?expense=${lunch.id}`);
    const drawer = page.getByRole('dialog', { name: 'Edit expense' });
    await expect(drawer.getByRole('button', { name: 'Delete' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Move', exact: true })).toHaveCount(0);
  });
});

test('Bills and Needs receipt narrow by Supplier and Date, kept in the address', { tag: '@portal.expenses.filters-supplier-date' }, async ({ page, step }) => {
  const business = { ...office(OFFICE_A, 'Nour Studio'), bills: true };
  const today = todayInJerusalem();
  const first = stubBill(1, today);
  const second = { ...stubBill(2, today), vendor: 'Bezeq' };
  // One expense with no receipt, so Needs receipt is one of the pages.
  const api = await documentWorld([backed(9, 'Corner cafe', '30.00', false)], { profiles: [business], bills: [first, second] });

  const rows = page.locator('[data-testid="expense-document-row"][data-source="bill"]');
  await api.stub('**/v1/suppliers/overview*', (route) =>
    route.fulfill({ json: { items: [first, second].map((b) => ({ vendorId: b.vendorId, name: b.vendor, openAmounts: [], overdueCount: 0, lastActivityOn: today })), nextCursor: null } }),
  );

  await step('Open To pay with two open bills from two suppliers', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?view=bills`);
    await expect(rows).toHaveCount(2);
  });

  await step('Choose one Supplier', async () => {
    await page.getByLabel('Supplier').selectOption({ label: 'Bezeq' });
    await expect(page).toHaveURL(new RegExp(`vendorId=${second.vendorId}`));
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Bezeq');
  });

  await step('Open Needs receipt with a Date range ending in the year 2000', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses?view=needs&to=2000-01-01`);
    await expect(page.getByTestId('needs-receipt-row')).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page).not.toHaveURL(/to=/);
  });
});

const PAID_FIRM = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' as const };
const paidQuestion = (page: Page) => page.getByRole('group', { name: 'How was it paid?' });

test('A scan under review is answered Card and approved with it', { tag: '@portal.expenses.paid-how-review' }, async ({ page, step }) => {
  const today = todayInJerusalem();
  const read = {
    readerVersion: 'phone-1.4',
    date: { value: today, source: 'qr', confidence: 0.98 },
    totalMinor: { value: '4500', source: 'qr', confidence: 0.98 },
    currency: { value: 'ILS', source: 'qr', confidence: 0.98 },
    vendorName: { value: 'Super-Pharm', source: 'qr', confidence: 0.95 },
  };
  const scan = libraryReceipt(1, { filename: 'slip.jpg', suggested: read, receivedOn: today });
  const api = new FakeApi({ profiles: [PAID_FIRM], categories: [office_], receipts: [scan] });

  await step('Open a To-review receipt on a business profile', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses/receipts/${scan.id}`);
    await expect(paidQuestion(page)).toBeVisible();
  });
  await step('Choose Card under How was it paid?', async () => {
    await pickCategory(page.getByLabel('Category'), 'Office supplies');
    await paidQuestion(page).getByRole('button', { name: 'Card' }).click();
    await expect(paidQuestion(page).getByRole('button', { name: 'Card' })).toHaveAttribute('aria-pressed', 'true');
  });
  await step('Approve and file', async () => {
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect.poll(() => api.calls('POST', new RegExp(`/receipts/${scan.id}/approve$`)).length).toBe(1);
    expect(api.last('POST', new RegExp(`/receipts/${scan.id}/approve$`))?.body).toMatchObject({ paidWith: 'CARD' });
  });
});

test('Log expense answered Not paid yet becomes a bill due in 30 days', { tag: '@portal.expenses.not-paid-bill' }, async ({ page, step }) => {
  const today = todayInJerusalem();
  const api = new FakeApi({ profiles: [PAID_FIRM], categories: [office_] });

  await step('Open Log expense on a business profile and type a vendor, an amount and a category', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?newExpense=true`);
    const drawer = page.getByRole('dialog', { name: 'Record expense' });
    await drawer.getByLabel(/^Supplier(?!['’])/).fill('Bezeq');
    await drawer.getByPlaceholder('0.00').fill('230');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
  });
  await step('Choose Not paid yet', async () => {
    await paidQuestion(page).getByRole('button', { name: 'Not paid yet' }).click();
    await expect(paidQuestion(page).getByLabel('Due date')).toHaveValue(dmy(daysAfter(today, 30)));
  });
  await step('Save', async () => {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('POST', /\/v1\/expenses\/[^/]+\/make-bill$/).length).toBe(1);
    expect(api.last('POST', /\/make-bill$/)?.body).toEqual({ dueDate: daysAfter(today, 30) });
  });
  await step('Open Bills', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses?view=bills`);
    await expect(page.locator('[data-testid="expense-document-row"][data-source="bill"]').filter({ hasText: 'Bezeq' })).toContainText('₪230.00');
  });
});

test('Saving with no answer keeps the expense unanswered', { tag: '@portal.expenses.paid-later' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [PAID_FIRM], categories: [office_] });

  await step('Open Log expense on a business profile and type an amount and a category', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?newExpense=true`);
    const drawer = page.getByRole('dialog', { name: 'Record expense' });
    await drawer.getByPlaceholder('0.00').fill('12.50');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
  });
  await step('Leave How was it paid? empty and Save', async () => {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('POST', '/v1/expenses').length).toBe(1);
    expect(api.last('POST', '/v1/expenses')?.body).not.toHaveProperty('paidWith');
  });
});


/**
 * MUT-1809 (epic MUT-1402, Basel's pick A): a supplier's credit note applies inside the To review drawer, and from the bill.
 * The in-memory API (qa/support/reviewApi.ts, `credits`) answers the supplier-credit and bill routes like the server's.
 */
const creditDrawer = (page: Page) => page.getByRole('dialog', { name: CREDIT_PARTY });
const billsAt = `/p/${REVIEW_PROFILE}/expenses?view=bills&bill=${CREDIT_BILL}`;

test('A credit note is applied to the bill it names from the To review drawer, and Undo takes it back', { tag: '@portal.expenses.credit-note-apply' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, credits: true });
  await step('Open To review and the credit note', async () => {
    await api.open(page, REVIEW);
    await page.getByRole('button', { name: new RegExp(CREDIT_PARTY) }).click();
    await expect(creditDrawer(page)).toBeVisible();
  });
  await step('The bill it names is chosen, with the amount', async () => {
    await expect(creditDrawer(page).getByRole('radio', { name: /Bill INV-4471/ })).toBeChecked();
    await expect(creditDrawer(page).getByLabel('Amount')).toHaveValue('234.00');
  });
  await step('Apply', async () => {
    await creditDrawer(page).getByRole('button', { name: 'Apply ₪234.00' }).click();
    await expect.poll(() => api.calls('POST', /\/v1\/supplier-credits$/).length).toBe(1);
    expect(api.calls('POST', /\/v1\/supplier-credits$/)[0]?.body).toMatchObject({ apply: { amount: '234.00' } });
    await expect(page.getByText('Applied to bill INV-4471')).toBeVisible();
  });
  await step('The bill is lower by the credit and lists it', async () => {
    await page.goto(billsAt);
    const drawer = page.getByRole('dialog', { name: CREDIT_PARTY });
    await expect(drawer.getByRole('group', { name: 'Amounts' })).toContainText('₪936.00');
    await expect(drawer.getByText('Credit note CN-1043')).toBeVisible();
  });
  await step('Remove the credit: the bill owes it again', async () => {
    await page.getByRole('dialog', { name: CREDIT_PARTY }).getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByRole('dialog', { name: CREDIT_PARTY }).getByRole('group', { name: 'Amounts' })).toContainText('₪1,170.00');
  });
});

test('A credit note kept on the supplier is applied later from the supplier\'s bill', { tag: '@portal.expenses.credit-note-keep-open' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, credits: true });
  await step('Open the credit note and keep it as credit', async () => {
    await api.open(page, REVIEW);
    await page.getByRole('button', { name: new RegExp(CREDIT_PARTY) }).click();
    await creditDrawer(page).getByRole('radio', { name: /Bill INV-4471/ }).waitFor();
    await creditDrawer(page).getByRole('button', { name: 'Keep as credit' }).click();
    await expect.poll(() => api.calls('POST', /\/v1\/supplier-credits$/).length).toBe(1);
    expect(api.calls('POST', /\/v1\/supplier-credits$/)[0]?.body).not.toHaveProperty('apply');
    await expect(page.getByText('Kept as credit')).toBeVisible();
  });
  await step('The supplier\'s bill offers the credit left', async () => {
    await page.goto(billsAt);
    const drawer = page.getByRole('dialog', { name: CREDIT_PARTY });
    await expect(drawer.getByText('Credit left ₪234.00')).toBeVisible();
    await drawer.getByRole('button', { name: 'Apply', exact: true }).click();
  });
  await step('Apply credit chooses the credit that names this bill and applies it', async () => {
    const pane = page.getByRole('dialog', { name: `Apply credit · ${CREDIT_PARTY}` });
    await expect(pane.getByRole('radio', { name: /Credit note CN-1043/ })).toBeChecked();
    await pane.getByRole('button', { name: 'Apply ₪234.00' }).click();
    await expect.poll(() => api.calls('POST', /\/applications$/).length).toBe(1);
  });
  await step('The bill is lower by the credit', async () => {
    const drawer = page.getByRole('dialog', { name: CREDIT_PARTY });
    await expect(drawer.getByRole('group', { name: 'Amounts' })).toContainText('₪936.00');
    await expect(drawer.getByText('Credit note CN-1043')).toBeVisible();
  });
});

/** MUT-1826 (MUT-1809 follow-up, pick A): part applied stays in To review, "Other bill…", and the supplier asked first. */
test('A credit note applied in part stays in To review with what is left; the rest goes to another bill', { tag: '@portal.expenses.credit-note-partial-apply' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, credits: true, otherBill: true });
  await step('Open the credit note and apply part of it to the bill it names', async () => {
    await api.open(page, REVIEW);
    await page.getByRole('button', { name: new RegExp(CREDIT_PARTY) }).click();
    await expect(creditDrawer(page).getByRole('radio', { name: /Bill INV-4471/ })).toBeChecked();
    await creditDrawer(page).getByLabel('Amount').fill('100');
    await creditDrawer(page).getByRole('button', { name: 'Apply ₪100.00' }).click();
    await expect.poll(() => api.calls('POST', /\/v1\/supplier-credits$/).length).toBe(1);
    await expect(page.getByText('Applied to bill INV-4471')).toBeVisible();
  });
  await step('The credit note stays, saying what is left', async () => {
    await expect(creditDrawer(page)).toBeVisible();
    await expect(creditDrawer(page).getByText('Credit left ₪134.00')).toBeVisible();
  });
  await step('Pick another bill of the supplier and apply the rest through the same credit', async () => {
    await creditDrawer(page).getByRole('combobox', { name: 'Other bill…' }).selectOption(`bill:${OTHER_BILL}`);
    await expect(creditDrawer(page).getByRole('radio', { name: /Bill INV-5000/ })).toBeChecked();
    await creditDrawer(page).getByRole('button', { name: 'Apply ₪134.00' }).click();
    await expect.poll(() => api.calls('POST', /\/applications$/).length).toBe(1);
    expect(api.calls('POST', /\/applications$/)[0]?.body).toMatchObject({ billId: OTHER_BILL, amount: '134.00' });
  });
  await step('The credit note has left To review', async () => {
    await expect(page.getByRole('button', { name: new RegExp(CREDIT_PARTY) })).toHaveCount(0);
  });
});

test('A credit note whose read lacks the supplier asks for it first', { tag: '@portal.expenses.credit-note-ask-supplier' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, credits: true, askSupplier: true });
  await step('Open the credit note: it asks for the supplier and offers no bill yet', async () => {
    await api.open(page, REVIEW);
    await page.getByRole('button', { name: new RegExp(CREDIT_PARTY) }).click();
    await expect(page.getByLabel('Supplier')).toBeVisible();
    await expect(page.getByRole('radiogroup')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Keep as credit' })).toBeDisabled();
  });
  await step('Type the supplier: its bills are listed', async () => {
    await page.getByLabel('Supplier').fill(CREDIT_PARTY);
    await expect(page.getByRole('radio', { name: /Bill INV-4471/ })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Keep as credit' })).toBeEnabled();
  });
});

/**
 * MUT-1796 (epic MUT-1402): the VAT line on Needs receipt, over qa/support/vatAtRiskApi.ts (MUT-1795's routes). Seven
 * expenses without a receipt in Nov–Dec whose VAT is ₪779, Nazareth Paper's ₪360 the biggest; two older ones outside.
 */
const VAT_NEEDS = `/p/${VAT_PROFILE}/expenses?view=needs`;
const vatLine = (page: Page) => page.getByTestId('vat-at-risk-line');
const PDF_FILE = { mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 qa') };

test('Needs receipt opens with the VAT that might be missed, the count and the period', { tag: '@portal.expenses.vat-at-risk-line' }, async ({ page, step }) => {
  const api = new VatAtRiskApi();
  await step('Open Expenses › Needs receipt', async () => {
    await api.open(page, VAT_NEEDS);
    await expect(page.getByTestId('needs-receipt-row')).toHaveCount(9);
  });
  await step('Read the line', async () => {
    await expect(vatLine(page)).toContainText('You might miss');
    await expect(page.getByTestId('vat-at-risk-figure')).toContainText('₪779');
    await expect(page.getByTestId('vat-at-risk-meta')).toHaveText('7 expenses · Nov–Dec');
    await expect(vatLine(page).getByRole('button', { name: /Add receipts/ })).toBeVisible();
    await expect(vatLine(page).getByRole('button', { name: 'Later' })).toBeVisible();
    await expect(vatLine(page)).not.toContainText('₪4,');
  });
});

test('The figure narrows the list to the VAT period and the line stays', { tag: '@portal.expenses.vat-at-risk-filter' }, async ({ page, step }) => {
  const api = new VatAtRiskApi();
  await api.open(page, VAT_NEEDS);
  await step('Press the figure', async () => {
    await page.getByTestId('vat-at-risk-figure').click();
    await expect(page).toHaveURL(/from=2026-11-01/);
    await expect(page).toHaveURL(/to=2026-12-31/);
  });
  await step('The line stays on the narrowed list', async () => {
    await expect(vatLine(page)).toBeVisible();
    await expect(page.getByTestId('vat-at-risk-figure')).toContainText('₪779');
  });
});

test('Attaching a receipt takes the row off and the figure follows the rows', { tag: '@portal.expenses.vat-at-risk-drops' }, async ({ page, step }) => {
  const api = new VatAtRiskApi();
  await api.open(page, VAT_NEEDS);
  await step('Attach a receipt to Nazareth Paper', async () => {
    const row = page.getByTestId('needs-receipt-row').filter({ hasText: 'Nazareth Paper' });
    await row.getByTestId('needs-receipt-input').setInputFiles({ name: 'paper.pdf', ...PDF_FILE });
    await expect(page.getByText('Receipt attached')).toBeVisible();
  });
  await step('The figure and the count follow', async () => {
    await expect(page.getByTestId('vat-at-risk-figure')).toContainText('₪419');
    await expect(page.getByTestId('vat-at-risk-meta')).toHaveText('6 expenses · Nov–Dec');
    await expect(page.getByTestId('needs-receipt-row').filter({ hasText: 'Nazareth Paper' })).toHaveCount(0);
  });
});

test('When the last expense of the period leaves, the line closes and nothing says all done', { tag: '@portal.expenses.vat-at-risk-cleared' }, async ({ page, step }) => {
  const api = new VatAtRiskApi({ inPeriod: 1 });
  await api.open(page, VAT_NEEDS);
  await step('Mark the one expense of the period Without receipt', async () => {
    await expect(vatLine(page)).toBeVisible();
    await page.getByTestId('needs-receipt-row').filter({ hasText: 'Nazareth Paper' }).getByRole('button', { name: 'Without receipt' }).click();
  });
  await step('The line is gone and the older rows are still listed', async () => {
    await expect(vatLine(page)).toHaveCount(0);
    await expect(page.getByTestId('needs-receipt-row')).toHaveCount(2);
    await expect(page.getByText(/all done/i)).toHaveCount(0);
  });
});

test('Without a VAT rate the line says how many expenses need a receipt, never ₪0', { tag: '@portal.expenses.vat-at-risk-count-only' }, async ({ page, step }) => {
  const api = new VatAtRiskApi({ countOnly: true });
  await step('Open Needs receipt', async () => {
    await api.open(page, VAT_NEEDS);
  });
  await step('The line gives the count and no figure', async () => {
    await expect(vatLine(page)).toContainText('7 expenses need a receipt · Nov–Dec');
    await expect(vatLine(page)).not.toContainText('₪');
  });
});

test('A profile that files no VAT sees no line', { tag: '@portal.expenses.vat-at-risk-exempt' }, async ({ page, step }) => {
  const api = new VatAtRiskApi({ exempt: true });
  await step('Open Needs receipt on a profile that is not VAT-registered', async () => {
    await api.open(page, VAT_NEEDS);
    await expect(page.getByTestId('needs-receipt-row')).toHaveCount(9);
  });
  await step('There is no VAT line', async () => {
    await expect(vatLine(page)).toHaveCount(0);
  });
});

test('Add receipts offers Upload, Email in and Share list', { tag: '@portal.expenses.vat-at-risk-add' }, async ({ page, context, step }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }));
  const api = new VatAtRiskApi({ address: true });
  await api.open(page, VAT_NEEDS);
  const menu = page.getByRole('menu', { name: 'Add receipts' });

  await step('Open Add receipts', async () => {
    await vatLine(page).getByRole('button', { name: /Add receipts/ }).click();
    await expect(menu.getByRole('menuitem')).toHaveText(['Upload', 'Email in', 'Share list']);
  });
  await step('Upload two files', async () => {
    const chooser = page.waitForEvent('filechooser');
    await menu.getByRole('menuitem', { name: 'Upload' }).click();
    await (await chooser).setFiles([{ name: 'a.pdf', ...PDF_FILE }, { name: 'b.pdf', ...PDF_FILE }]);
    await expect.poll(() => api.calls('POST', /^\/v1\/receipts\/uploads$/).length).toBe(2);
  });
  await step('Email in copies the receipts address', async () => {
    await vatLine(page).getByRole('button', { name: /Add receipts/ }).click();
    await menu.getByRole('menuitem', { name: 'Email in' }).click();
    await expect(page.getByText('Address copied')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(VAT_ADDRESS);
  });
  await step('Share list copies the period’s rows', async () => {
    await vatLine(page).getByRole('button', { name: /Add receipts/ }).click();
    await menu.getByRole('menuitem', { name: 'Share list' }).click();
    await expect(page.getByText('List copied')).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text.split('\n')[0]).toBe('Receipts needed · Nov–Dec');
    expect(text).toContain('Nazareth Paper · Dec 5, 2026 · ₪2,360.00');
    expect(text).not.toContain('HOT');
  });
});

test('Later hides the line on the server and Undo brings it back', { tag: '@portal.expenses.vat-at-risk-later' }, async ({ page, step }) => {
  const api = new VatAtRiskApi();
  await api.open(page, VAT_NEEDS);
  await step('Press Later', async () => {
    await vatLine(page).getByRole('button', { name: 'Later' }).click();
    await expect(vatLine(page)).toHaveCount(0);
    expect(api.calls('POST', /vat-at-risk\/later$/).map((c) => c.body)).toEqual([{ periodKey: '2026-11' }]);
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  });
  await step('Press Undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(vatLine(page)).toBeVisible();
    expect(api.calls('DELETE', /vat-at-risk\/later$/)).toHaveLength(1);
  });
});

test('Someone who only reads sees the figure and no way to add receipts or say Later', { tag: '@portal.expenses.vat-at-risk-read-only' }, async ({ page, step }) => {
  const api = new VatAtRiskApi({ readOnly: true });
  await step('Open the client’s Needs receipt', async () => {
    await api.open(page, VAT_NEEDS);
    await expect(vatLine(page)).toBeVisible();
  });
  await step('Only the figure is there', async () => {
    await expect(page.getByTestId('vat-at-risk-figure')).toContainText('₪779');
    await expect(vatLine(page).getByRole('button', { name: /Add receipts/ })).toHaveCount(0);
    await expect(vatLine(page).getByRole('button', { name: 'Later' })).toHaveCount(0);
    await page.getByTestId('vat-at-risk-figure').click();
    await expect(page).toHaveURL(/from=2026-11-01/);
  });
});

/** MUT-2137 (epic MUT-1402): the supplier comes first and the customer sits behind "Assign to a customer" (CATEGORY_SETUP on). */
const withCustomer = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, categories: [office_, travel], extraFeatures: ['category_setup'] });

test('A new expense is saved without a customer field in sight', { tag: '@portal.expenses.supplier-first' }, async ({ page, step }) => {
  const api = withCustomer();
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  await step('Open a new expense: Supplier follows Amount, the switch is off, no Customer field', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await expect(drawer.getByRole('switch', { name: 'Assign to a customer' })).toHaveAttribute('aria-checked', 'false');
    await expect(drawer.getByLabel('Customer')).toHaveCount(0);
    const order = await drawer.locator('label.form-label').allTextContents();
    expect(order.findIndex((t) => /Supplier/.test(t))).toBeLessThan(order.findIndex((t) => /Category/.test(t)));
  });
  await step('Fill the amount and a category and save', async () => {
    await drawer.getByLabel('Amount').fill('12.50');
    await drawer.getByRole('combobox', { name: 'Category' }).click();
    await drawer.getByRole('option', { name: 'Travel' }).click();
    await drawer.getByRole('button', { name: 'Save' }).click();
  });
  await step('Confirm the save: the expense is sent', async () => {
    // The save asks to be confirmed (Undo or Confirm, a 6 s countdown). qa.ts's own handler presses Confirm the moment the
    // spec waits on the drawer, as most people do; the expense is sent at that press and the drawer closes.
    await expect(drawer).toHaveCount(0);
  });
  await step('The expense is sent', async () => {
    await expect.poll(() => api.last('POST', /^\/v1\/expenses$/)?.body).toBeTruthy();
  });
  expect(api.last('POST', /^\/v1\/expenses$/)?.body).not.toHaveProperty('customerId');
});

test('Assign to a customer: on shows the customer; off says it is removed and saving clears it', { tag: '@portal.expenses.assign-customer' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, categories: [office_], extraFeatures: ['category_setup'], expenses: [expense(1, { amount: '40.00', title: 'Fuel', categoryId: office_.id, customerId: C1 })] });
  const drawer = page.getByRole('dialog');
  const toggle = () => drawer.getByRole('switch', { name: 'Assign to a customer' });
  await step('Open an expense that has a customer: the switch is on and the customer shows', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?expense=${expense(1, { amount: '40.00' }).id}`);
    await expect(toggle()).toHaveAttribute('aria-checked', 'true');
    await expect(drawer.getByLabel('Customer')).toBeVisible();
  });
  await step('Turn it off: the note shows and the field is gone', async () => {
    await toggle().click();
    await expect(drawer.getByText('Removed when saved')).toBeVisible();
    await expect(drawer.getByLabel('Customer')).toHaveCount(0);
  });
  await step('Save: the customer and matter are sent as null', async () => {
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.last('PATCH', /^\/v1\/expenses\//)?.body).toMatchObject({ customerId: null, projectId: null });
  });
});

/**
 * MUT-1652 (MUT-1650 D5-D8): a business profile's Documents, Needs receipt and Without receipt. The three reads and
 * writes the FakeApi lacks are stubbed over the same expense objects it lists, so a mark moves a row as the server does.
 */
const NOUR_WITH_BILLS: StubProfile = { ...office(OFFICE_A, 'Nour Studio'), bills: true };
type Spent = ReturnType<typeof expense>;
type Backed = Spent & { backing: { state: string; documents: { receiptId: string; kind: string }[]; proof: boolean; vatDeductible: boolean; awaiting: 'NEEDS_RECEIPT' | null }; waived?: boolean };
const backed = (n: number, vendor: string, amount: string, documented: boolean, extra: Partial<Spent> & { waived?: boolean } = {}): Backed => ({
  ...expense(n, { amount, vendor, title: vendor, categoryId: travel.id, occurredOn: `2026-11-0${n}` }),
  backing: { state: 'PAID', documents: documented ? [{ receiptId: 'c0000000-0000-4000-8000-000000000001', kind: 'TAX_INVOICE_RECEIPT' }] : [], proof: documented, vatDeductible: false, awaiting: documented || extra.waived ? null : 'NEEDS_RECEIPT' },
  ...extra,
});
async function documentWorld(expenses: Backed[], extra: Partial<FakeApiSeed> = {}) {
  const api = new FakeApi({ profiles: [NOUR_WITH_BILLS], categories: [travel], extraFeatures: ['business_terms'], expenses, ...extra });
  const mark = (ids: string[], waived: boolean) => {
    for (const x of expenses.filter((e) => ids.includes(e.id))) Object.assign(x, { waived, backing: { ...x.backing, awaiting: waived ? null : 'NEEDS_RECEIPT' } });
    return ids;
  };
  await api.stub('**/v1/expenses/without-receipt', (route) => {
    const items = expenses.filter((x) => x.waived);
    const currencies = [...new Set(items.map((x) => x.currency))].map((currency) => {
      const mine = items.filter((x) => x.currency === currency);
      const minor = (rows: Backed[]) => rows.reduce((sum, x) => sum + Math.round(Number(x.amount) * 100), 0);
      const categories = [...new Set(mine.map((x) => x.categoryId))]
        .map((categoryId) => ({ categoryId, rows: mine.filter((x) => x.categoryId === categoryId) }))
        .sort((a, b) => Number(a.categoryId === null) - Number(b.categoryId === null) || minor(b.rows) - minor(a.rows))
        .map(({ categoryId, rows }) => ({ categoryId, totalMinor: String(minor(rows)), count: rows.length, share: Math.round((minor(rows) / minor(mine)) * 100) }));
      return { currency, total: (minor(mine) / 100).toFixed(2), count: mine.length, categories };
    });
    return route.fulfill({ json: { currencies, items, nextCursor: null } });
  });
  await api.stub('**/v1/expenses/needs-receipt/waive-month', (route) => {
    const { month } = route.request().postDataJSON() as { month: string };
    return route.fulfill({ json: { ids: mark(expenses.filter((x) => x.occurredOn.startsWith(month) && x.backing.awaiting === 'NEEDS_RECEIPT').map((x) => x.id), true) } });
  });
  await api.stub('**/v1/expenses/needs-receipt/unwaive', (route) => route.fulfill({ json: { ids: mark((route.request().postDataJSON() as { ids: string[] }).ids, false) } }));
  return api;
}
const expensePages = (page: Page) => page.getByRole('navigation', { name: 'Expenses pages' });

test('A business profile’s Expenses marks the ones with no receipt, which also wait in Needs receipt', { tag: '@portal.expenses.document-first' }, async ({ page, step }) => {
  const documented = backed(1, 'Paz fuel', '120.00', true);
  const bare = backed(2, 'Corner cafe', '30.00', false);
  const personal: StubProfile = { ...office(OFFICE_B, 'Home'), type: 'PERSONAL' };
  const api = await documentWorld([documented, bare], { profiles: [NOUR_WITH_BILLS, personal] });
  const rows = page.getByTestId('expense-document-row');

  await step('Record one expense with a receipt and one without, then open Expenses › Documents', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Paz fuel' }).getByTestId('expense-document-mark')).toHaveCount(0);
    await expect(rows.filter({ hasText: 'Corner cafe' }).getByTestId('expense-document-mark')).toHaveAttribute('data-mark', 'NEEDS_RECEIPT');
  });
  await step('Open Needs receipt: only the one without a receipt is listed', async () => {
    await expensePages(page).getByRole('link', { name: /Needs receipt/ }).click();
    await expect(page.getByTestId('needs-receipt-row')).toHaveCount(1);
    await expect(page.getByTestId('needs-receipt-row')).toContainText('Corner cafe');
  });
  await step('Switch to a personal profile and open Expenses: every expense, no Without receipt row', async () => {
    await page.goto(`/p/${OFFICE_B}/expenses`);
    const table = page.getByRole('table', { name: 'Expenses' });
    await expect(table).toContainText('Paz fuel');
    await expect(table).toContainText('Corner cafe');
    await expect(page.getByTestId('bucket-row-expense')).toHaveCount(0);
  });
});

test('A whole Needs receipt month is marked No receipt, and Undo brings it back', { tag: '@portal.expenses.no-receipt-month' }, async ({ page, step }) => {
  const expenses = [backed(1, 'Corner cafe', '30.00', false), backed(2, 'Kiosk', '20.00', false)];
  const api = await documentWorld(expenses);
  const rows = page.getByTestId('needs-receipt-row');

  await step('Open Expenses › Needs receipt with two November expenses', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expensePages(page).getByRole('link', { name: /Needs receipt/ }).click();
    await expect(rows).toHaveCount(2);
  });
  await step('Choose Without receipt this month on November', async () => {
    await page.getByTestId('needs-month-waive-2026-11').click();
    await expect(page.getByTestId('toast-live')).toHaveText(/2 marked Without receipt/);
    expect(api.last('POST', /^\/v1\/expenses\/needs-receipt\/waive-month$/)?.body).toEqual({ month: '2026-11' });
  });
  await step('Open Expenses › Documents: Without receipt is the last row, with its count and total', async () => {
    await expensePages(page).getByRole('link', { name: /Documents/ }).click();
    const bucket = page.getByTestId('bucket-row-expense');
    await expect(bucket).toContainText('Without receipt');
    await expect(bucket).toContainText('2 expenses');
    await expect(bucket).toContainText('50.00');
    await expect(page.locator('[data-testid="expense-document-row"], [data-testid="bucket-row-expense"]').last()).toHaveAttribute('data-testid', 'bucket-row-expense');
  });
  await step('Choose Undo on the toast: the rows are back in Needs receipt', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.last('POST', /^\/v1\/expenses\/needs-receipt\/unwaive$/)?.body).toEqual({ ids: expenses.map((x) => x.id) });
    await expensePages(page).getByRole('link', { name: /Needs receipt/ }).click();
    await expect(rows).toHaveCount(2);
  });
});

test('The Without receipt row opens a drawer by currency and category, and a row goes back', { tag: '@portal.expenses.without-receipt-drawer' }, async ({ page, step }) => {
  const expenses = [
    backed(1, 'Corner cafe', '30.00', false, { waived: true }),
    backed(2, 'Kiosk', '10.00', false, { waived: true, categoryId: null }),
    backed(3, 'Cloud host', '12.00', false, { waived: true, currency: 'USD' }),
  ];
  const api = await documentWorld(expenses);
  const drawer = page.getByRole('dialog', { name: 'Without receipt' });
  const byCategory = drawer.getByRole('region', { name: 'By category' });

  await step('With expenses marked No receipt in ILS and USD, open Expenses › Documents', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(page.getByTestId('bucket-row-expense')).toContainText('3 expenses');
  });
  await step('Open the Without receipt row', async () => {
    await page.getByTestId('bucket-row-expense').click();
    await expect(page).toHaveURL(/withoutReceipt=(1|true)/);
    await expect(drawer.getByRole('tablist', { name: 'Currency' })).toBeVisible();
    await expect(drawer).toContainText('40.00');
    await expect(drawer).toContainText('2 expenses');
    await expect(byCategory).toContainText('75%');
    await expect(byCategory).toContainText('25%');
    await expect(byCategory).toContainText(/Travel[\s\S]*No category/);
  });
  await step('Switch to USD, then back to ILS', async () => {
    await drawer.getByRole('tab', { name: 'USD' }).click();
    await expect(drawer).toContainText('12.00');
    await expect(drawer).toContainText('1 expense');
    await drawer.getByRole('tab', { name: 'ILS' }).click();
    await expect(drawer).toContainText('40.00');
  });
  await step('Choose Needs receipt on one expense: it is back in Needs receipt', async () => {
    await page.getByTestId(`bucket-expense-${expenses[0]!.id}`).getByRole('button', { name: 'Needs receipt' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/Back in Needs receipt/);
    expect(api.last('POST', /^\/v1\/expenses\/needs-receipt\/unwaive$/)?.body).toEqual({ ids: [expenses[0]!.id] });
    await drawer.getByRole('button', { name: 'Close' }).click();
    await expensePages(page).getByRole('link', { name: /Needs receipt/ }).click();
    await expect(page.getByTestId('needs-receipt-row')).toContainText('Corner cafe');
  });
});
