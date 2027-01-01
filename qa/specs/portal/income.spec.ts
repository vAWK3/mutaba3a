import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { FIRM, OFFICE_A, customer, malafatFirm, office } from '../../support/portal';
import { FakeApi, allocation, apiError, ceilingOf, customerSummary, daysAfter, payment, project, receivable, todayInJerusalem, dmy } from '../../support/portalApi';

/**
 * Income on an owned hosted profile (MUT-133): Add income (Received or Owed)
 * and Record payment on an open Owed entry. The in-memory API
 * (qa/support/portalApi.ts) records each POST, so the body and the
 * Idempotency-Key the portal sent are asserted, not just the screen.
 */

const C1 = customer(0).id;
const C2 = customer(1).id;

/** Income of the new navigation is one list: a row opens its drawer, and Record payment is in it. */
const incomeRow = (page: Page, name: string | RegExp) => page.getByTestId('income-row').filter({ hasText: name });
const openRow = (page: Page, name: string | RegExp) => incomeRow(page, name).locator('button.hp-idoc-row').click();
async function recordPayment(page: Page, name: string | RegExp) {
  await openRow(page, name);
  await page.getByTestId('record-payment-open').click();
}

async function pickClient(page: Page, label: string | RegExp, name: string) {
  const field = page.getByRole('dialog').getByLabel(label);
  await field.fill(name);
  await page.getByRole('dialog').getByRole('listbox').getByRole('option', { name, exact: true }).click();
  await expect(field).toHaveValue(name);
}

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

/** MUT-1591: after a save the drawer says what happened and where the document waits, until Close. */
const closeSavedCard = (page: import('@playwright/test').Page) => page.addLocatorHandler(page.getByTestId('next-step-done'), (done) => done.click());

test('an income save opens the save confirmation with the income art, then the entry is recorded', { tag: '@portal.income.save-feedback-animation' }, async ({ page, step }) => {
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
  });

  const moment = page.getByTestId('save-moment');
  await expect(moment).toBeVisible();
  await expect(moment.locator('[data-scene="save-income"]')).toBeVisible();
  expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(0);

  await step('Confirm the save', async () => {
    await page.getByTestId('save-moment-confirm').click();
    await expect(drawer).toHaveCount(0);
  });
  expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(1);
});

test('Add income, Received: amount, client and method go to the server, and the payment is listed', { tag: '@portal.income.add-received' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open Payments and choose + Add income', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await expect(page.getByRole('heading', { name: 'Nothing here.' })).toBeVisible();
    await page.locator('[data-income-add]').click();
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(/newIncome=received/);
    await expect(drawer.getByRole('radio', { name: 'Collected' })).toHaveAttribute('aria-checked', 'true');
    await expect(drawer.getByTestId('income-defaults')).toHaveText('ILS · today · cash');
  });

  await step('Type 1,200, pick Client 1, and choose Bank transfer under More details', async () => {
    await drawer.getByLabel('Amount').fill('1,200');
    await pickClient(page, 'Client (optional)', 'Client 1');
    await drawer.getByRole('button', { name: /More details/ }).click();
    await drawer.getByRole('radio', { name: 'Bank transfer' }).click();
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveValue(dmy(todayInJerusalem()));
  });

  await step('Save income', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    // MUT-1591: what was saved is said in the drawer, until Close
    await expect(page.getByRole('dialog').getByRole('status').first()).toHaveText(/Saved · .*1,200\.00.* collected from .*Client 1/);
    await page.getByTestId('next-step-done').click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The server got the canonical amount, the client and the method, with an Idempotency-Key', async () => {
    const post = api.last('POST', /^\/v1\/income$/);
    expect(post?.body).toEqual({ kind: 'received', amount: '1200.00', currency: 'ILS', occurredOn: todayInJerusalem(), customerId: C1, method: 'BANK', offerAfterSaving: false });
    expect(post?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(post?.headers['x-mutaba3a-profile']).toBe(OFFICE_A);
  });

  await step('The payment is on the list, and focus is back on + Add income', async () => {
    const row = incomeRow(page, /Client 1/);
    await expect(row).toContainText('1,200.00');
    await expect(row.getByTestId('income-row-state')).toHaveText('Collected');
    await expect(page.locator('[data-income-add]')).toBeFocused();
  });
});

const invoicingApi = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'ready' });
const issuedBody = (api: FakeApi) => api.last('POST', /^\/v1\/issued-documents$/)?.body;

test('Issue a document first from Income: a tax invoice/receipt for a client names no recorded entry and carries the payment', { tag: '@portal.income.issue-document-first' }, async ({ page, step }) => {
  const api = invoicingApi();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open Income and choose Issue document', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('issue-open').click();
    await expect(drawer).toBeVisible();
  });
  await step('Pick a tax invoice/receipt for Client 1, 1,180, and issue it', async () => {
    await drawer.getByRole('radio', { name: 'Tax invoice/receipt' }).click();
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByLabel('Description').fill('Work');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('1180');
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice/receipt 1');
  });
  await step('The document carried its own payment and named no recorded entry, so nothing else was recorded', async () => {
    expect(issuedBody(api)).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', payment: { method: expect.any(String) } });
    expect(issuedBody(api)).not.toHaveProperty('fromEntry');
    expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(0);
  });
});

test('Record income first, then issue its document from the offer: the document names the recorded entry and no second entry is recorded', { tag: '@portal.income.record-then-issue' }, async ({ page, step }) => {
  const api = invoicingApi();
  const income = page.getByRole('dialog', { name: 'New income' });
  const issue = page.getByRole('dialog', { name: 'Issue a document' });
  const toast = page.getByTestId('toast-live');

  await step('Record income Received for Client 1, 1,180', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('1180');
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
    // MUT-1957 (option B): the drawer becomes the result card with the offer
    await expect(income.getByText(/Saved/)).toBeVisible();
    await expect(toast).toHaveCount(1);
  });
  await step('Issue its document from the offer', async () => {
    await income.getByRole('button', { name: 'Issue a tax invoice/receipt' }).click();
    await expect(issue).toBeVisible();
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toBeVisible();
  });
  await step('The document names the recorded Received and nothing else was recorded', async () => {
    expect(issuedBody(api)).toMatchObject({ fromEntry: { kind: 'received', id: expect.any(String) } });
    expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(1);
  });
});

test('Add income, Received, with Card: the method row reads Cash, Card, Bank transfer; Card names the account it went into and is listed as Card', { tag: '@portal.income.received-card' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await closeSavedCard(page);
  await step('Open Payments and choose + Add income', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await expect(drawer).toBeVisible();
  });
  await step('Type 1,200 and open More details: the method row is Cash, Card, Bank transfer', async () => {
    await drawer.getByLabel('Amount').fill('1,200');
    await drawer.getByRole('button', { name: /More details/ }).click();
    const methods = drawer.getByRole('radiogroup', { name: 'Method' }).getByRole('radio');
    await expect(methods).toHaveText(['Cash', 'Card', 'Cheque', 'Bank transfer']);
    await expect(drawer.locator('.hp-account-line')).toHaveCount(0);
  });
  await step('Choose Card: the Into account line shows; Save income', async () => {
    await drawer.getByRole('radio', { name: 'Card' }).click();
    await expect(drawer.locator('.hp-account-line')).toBeVisible();
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
  });
  await step('The server got CARD and the payment is listed as collected', async () => {
    expect(api.last('POST', /^\/v1\/income$/)?.body).toMatchObject({ kind: 'received', method: 'CARD' });
    await expect(page.getByTestId('income-row').getByTestId('income-row-state')).toHaveText('Collected');
  });
});

test('Add income dated more than ten years back is refused at the date field, not as a future date (MUT-227)', { tag: '@portal.income.date-too-old' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open Payments and choose + Add income', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await expect(drawer).toBeVisible();
  });

  await step('Type 1,200, pick Client 1, and set the date to 2001-03-04 under More details', async () => {
    await drawer.getByLabel('Amount').fill('1,200');
    await pickClient(page, 'Client (optional)', 'Client 1');
    await drawer.getByRole('button', { name: /More details/ }).click();
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill('2001-03-04');
  });

  await step('Save income; the server refuses the date as more than ten years ago', async () => {
    api.once('POST', /^\/v1\/income$/, apiError(422, 'VALIDATION_FAILED', { reason: 'DATE_INVALID', field: 'occurredOn', bound: 'past' }));
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer.getByText("The date can't be more than ten years ago")).toBeVisible();
    await expect(drawer.getByText("The date can't be later than today")).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/income$/)?.body).toMatchObject({ occurredOn: '2001-03-04' });
  });

  await step('The drawer stays open with the entry as typed', async () => {
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel('Amount')).toHaveValue('1,200');
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('04/03/2001');
  });
});

test('Add income, Owed, dated 30 days ahead saves with that date; a Received dated tomorrow is refused', { tag: '@portal.income.add-owed-future' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });
  const ahead = daysAfter(todayInJerusalem(), 30);

  await closeSavedCard(page);
  await step('Open Payments and choose + Add income: Received is chosen', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await expect(drawer.getByRole('radio', { name: 'Collected' })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Type 1,200 and set the date to tomorrow under More details, then save: refused, nothing sent', async () => {
    await drawer.getByLabel('Amount').fill('1,200');
    await drawer.getByRole('button', { name: /More details/ }).click();
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveAttribute('max', todayInJerusalem());
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill(dayAfter(todayInJerusalem()));
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer.getByText("The date can't be later than today")).toBeVisible();
    expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(0);
  });

  await step('Open the Owed list and choose + Add income: Owed is chosen', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await expect(drawer.getByRole('radio', { name: 'To collect' })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Type 750, pick Client 1, set the date 30 days ahead under More details and save', async () => {
    await drawer.getByLabel('Amount').fill('750');
    await pickClient(page, 'Client', 'Client 1');
    await drawer.getByRole('button', { name: /More details/ }).click();
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveAttribute('max', ceilingOf(todayInJerusalem()));
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill(ahead);
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/income$/)?.body).toMatchObject({ kind: 'owed', amount: '750.00', currency: 'ILS', occurredOn: ahead, customerId: C1 });
  });

  await step('The new row reads Not yet due and still takes Record payment', async () => {
    const row = incomeRow(page, /Client 1/);
    await expect(row.getByTestId('income-row-state')).toHaveText('To collect');
    await expect(row.getByTestId('income-row-late')).toHaveCount(0);
    await openRow(page, /Client 1/);
    await expect(page.getByTestId('record-payment-open')).toBeVisible();
  });
});

test('Add income, Owed: what is missing is said at the field, a refusal or a dropped connection keeps the entry, and a retry never writes twice', { tag: '@portal.income.owed-errors' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await closeSavedCard(page);
  await step('Open the Owed list and choose + Add income: Owed is chosen', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await expect(drawer.getByRole('radio', { name: 'To collect' })).toHaveAttribute('aria-checked', 'true');
    await expect(drawer.getByTestId('income-defaults')).toHaveText('ILS · today · due the 15th of next month');
  });

  await step('Save with nothing filled in', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer.getByText('Enter an amount')).toBeVisible();
    await expect(drawer.getByText('To collect needs a client')).toBeVisible();
    expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(0);
  });

  await step('Type $50 on an ILS entry', async () => {
    await drawer.getByLabel('Amount').fill('$50');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer.getByText('That amount is in USD; this entry is in ILS')).toBeVisible();
  });

  await step('Fix it: 750 for Client 1, for a brand audit; the server says that client is not on this profile', async () => {
    await drawer.getByLabel('Amount').fill('750');
    await pickClient(page, 'Client', 'Client 1');
    await drawer.getByLabel('What was it for?').fill('Brand audit');
    api.once('POST', /^\/v1\/income$/, apiError(422, 'VALIDATION_FAILED', { reason: 'CUSTOMER_NOT_FOUND', field: 'customerId' }));
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer.getByText("This client isn't on this profile")).toBeVisible();
    await expect(drawer).toBeVisible();
  });

  await step('Pick Client 2 instead; the connection drops on Save', async () => {
    await pickClient(page, 'Client', 'Client 2');
    api.once('POST', /^\/v1\/income$/, 'abort');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(page.getByRole('alert')).toContainText('Not saved.');
    await expect(drawer.getByLabel('Amount')).toHaveValue('750');
  });

  await step('Save again: it lands once, under the same Idempotency-Key as the dropped try', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/Saved · .*750\.00.* to collect from .*Client 2/);
    const [refused, dropped, saved] = api.calls('POST', /^\/v1\/income$/);
    expect(saved.body).toEqual({ kind: 'owed', amount: '750.00', currency: 'ILS', occurredOn: todayInJerusalem(), customerId: C2, title: 'Brand audit' });
    expect(saved.headers['idempotency-key']).toBe(dropped.headers['idempotency-key']);
    expect(saved.headers['idempotency-key']).not.toBe(refused.headers['idempotency-key']);
  });

  await step('The new entry is open on the Owed list, ready to take a payment', async () => {
    const row = incomeRow(page, /Client 2/);
    await expect(row).toContainText('750.00');
    await openRow(page, /Client 2/);
    await expect(page.getByTestId('record-payment-open')).toBeVisible();
  });
});

test('Record payment on an open Owed entry: the drawer says what the amount leaves, and the entry shows what is still owed', { tag: '@portal.income.record-payment' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true,
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    receivables: [receivable(1, { customerId: C1, gross: '500.00', dueDate: '2026-10-30' }), receivable(2, { customerId: C2, gross: '900.00', origin: 'INSTALLMENT' })],
  });
  const drawer = page.getByRole('dialog', { name: /Record payment · .*500\.00.* left/ });
  const amount = drawer.getByLabel('Amount (ILS)');
  const record = drawer.getByRole('button', { name: 'Record payment' });

  await step('Open the Owed list: only the entry captured here offers Record payment', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await openRow(page, /Client 2/);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('record-payment-open')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(incomeRow(page, /Client 1/)).toContainText('500.00');
  });

  await step('Choose Record payment for Client 1: the whole 500 is offered', async () => {
    await recordPayment(page, 'Client 1');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Client 1 · — · due Oct 30, 2026');
    await expect(amount).toHaveValue('500.00');
    await expect(drawer.getByRole('status')).toHaveText('Collected in full');
    await expect(drawer.getByLabel('Collected on')).toHaveValue(dmy(todayInJerusalem()));
  });

  await step('Type 700: more than is left, so it cannot be recorded', async () => {
    await amount.fill('700');
    await expect(drawer.getByRole('status')).toHaveText(/Exceeds what's left \(.*500\.00.*\)/);
    await expect(record).toBeDisabled();
  });

  await step('Type 200 by bank transfer; the server says less is left now', async () => {
    await amount.fill('200');
    await expect(drawer.getByRole('status')).toHaveText(/300\.00.* left/);
    await drawer.getByRole('radio', { name: 'Bank transfer' }).click();
    api.once('POST', /\/settle$/, apiError(422, 'VALIDATION_FAILED', { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', outstanding: '150.00' }));
    await record.click();
    await expect(drawer.getByText(/That's more than what's left now \(.*150\.00.*\)/)).toBeVisible();
    await expect(amount).toHaveValue('200');
  });

  await step('Record it again', async () => {
    await record.click();
    // MUT-1591: what was saved is said in the drawer, until Close
    await expect(page.getByRole('dialog').getByRole('status').first()).toHaveText(/Payment recorded · .*200\.00.* from .*Client 1/);
    await page.getByTestId('next-step-done').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const settle = api.last('POST', /\/settle$/);
    expect(settle?.path).toBe(`/v1/receivables/${receivable(1, { customerId: C1, gross: '0' }).id}/settle`);
    expect(settle?.body).toEqual({ amount: '200.00', paidAt: todayInJerusalem(), method: 'BANK', offerAfterSaving: false });
    expect(settle?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  await step('The entry is partly paid with 300 outstanding, and still offers Record payment', async () => {
    const row = incomeRow(page, /Client 1/);
    await expect(row.locator('.hp-idoc-left')).toContainText(/300\.00.*500\.00/);
    await openRow(page, /Client 1/);
    await expect(page.getByTestId('record-payment-open')).toBeVisible();
  });
});

test('Won\'t be paid on the owed item writes off the unpaid rest; it leaves Owed, the Written off row lists it, and Undo brings it back', { tag: '@portal.income.write-off' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true,
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    receivables: [receivable(1, { customerId: C1, gross: '500.00', dueDate: '2026-10-30' })],
  });
  const item = page.getByTestId('owed-item-summary');
  const writeOff = page.getByRole('dialog', { name: 'Won\'t be paid' });

  await closeSavedCard(page);
  await step('Open the owed item: its summary, Won\'t be paid and Record payment in the footer', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await openRow(page, /Client 1/);
    await expect(item).toContainText('500.00');
    await expect(page.getByTestId('record-payment-open')).toBeVisible();
    await page.getByTestId('write-off-open').click();
    await expect(writeOff).toBeVisible();
    await expect(writeOff.getByText('To write off')).toBeVisible();
    await expect(writeOff.getByTestId('write-off-rest')).toContainText('500.00');
  });

  await step('Give a reason and confirm', async () => {
    await writeOff.getByLabel('Reason (optional)').fill('Client closed');
    await writeOff.getByRole('button', { name: /^Write off .*500\.00/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const post = api.last('POST', /\/write-off$/);
    expect(post?.body).toEqual({ date: todayInJerusalem(), reason: 'Client closed' });
    expect(post?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    await expect(page.getByTestId('toast-live')).toContainText('Written off ·');
    await expect(incomeRow(page, /Client 1/)).toHaveCount(0);
  });

  await step('The Written off tab lists it; Undo brings it back', async () => {
    await page.getByRole('tab', { name: 'Written off' }).click();
    await expect(page.getByTestId('income-row')).toHaveCount(1);
    await expect(page.getByTestId('income-row-state')).toHaveText('Written off');
    await page.getByTestId('income-undo-write-off').click();
    await expect.poll(() => api.calls('POST', /\/undo-write-off$/).length).toBe(1);
    await page.getByRole('tab', { name: 'To collect' }).click();
    await expect(incomeRow(page, /Client 1/)).toContainText('500.00');
  });
});

test('Add income from a client’s page starts as Owed with that client filled in', { tag: '@portal.income.from-client' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    customerSummaries: [customerSummary(C2, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', status: 'UP_TO_DATE', matters: [] })],
  });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open Client 2 and choose + Add income', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C2}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Client 2' })).toBeVisible();
    await page.locator('[data-income-add]').click();
    await expect(drawer.getByRole('radio', { name: 'To collect' })).toHaveAttribute('aria-checked', 'true');
    await expect(drawer.getByLabel('Client', { exact: true })).toHaveValue('Client 2');
  });

  await step('Type 300 and save', async () => {
    await drawer.getByLabel('Amount').fill('300');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/income$/)?.body).toMatchObject({ kind: 'owed', amount: '300.00', customerId: C2 });
  });

  await step('It is on the client’s ledger card', async () => {
    await expect(page.getByTestId('ledger-card')).toContainText('300.00');
  });
});

// ---------------------------------------------------------------- MUT-224: changing a date

const owedEntry = () => receivable(31, { customerId: C1, gross: '500.00', dueDate: '2026-11-15', postingDate: '2026-10-08' });
const receivedEntry = () => payment(41, { customerId: C1, amount: '300.00', receivedOn: '2026-10-08', mine: true });
const dayAfter = (iso: string) => daysAfter(iso, 1);

test('An Owed entry’s date is changed from the Owed list; the Date column shows it and its due date stays', { tag: '@portal.income.redate-owed' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const drawer = page.getByRole('dialog', { name: 'Change the date' });
  const row = () => incomeRow(page, /Client 1/);

  await step('Open the Owed list and open the Owed entry from its row', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await expect(row()).toContainText('Oct 8, 2026');
    await row().locator('button.hp-idoc-row').click();
    await expect(page).toHaveURL(new RegExp(`income=${owed.id}`));
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('Due Nov 15, 2026 — stays as it is')).toBeVisible();
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('08/10/2026');
    await expect(drawer.getByLabel('Amount')).toHaveCount(0);
  });

  await step('Pick a date last month and save', async () => {
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill('2026-09-20');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page).not.toHaveURL(/income=/);
  });

  await step('The server got the date with If-Match, and the row shows the new day with the same due date', async () => {
    const patch = api.last('PATCH', new RegExp(`^/v1/income/${owed.id}$`));
    expect(patch?.body).toEqual({ occurredOn: '2026-09-20' });
    expect(patch?.headers['if-match']).toBe('1');
    await expect(row()).toContainText('Sep 20, 2026');
    await row().locator('button.hp-idoc-row').click();
    await expect(drawer.getByText('Due Nov 15, 2026 — stays as it is')).toBeVisible();
  });
});

test('A Received payment’s date is changed from Payments by its Received cell', { tag: '@portal.income.redate-received' }, async ({ page, step }) => {
  const received = receivedEntry();
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, payments: [received] });
  const drawer = page.getByRole('dialog', { name: 'Change the collected date' });
  const row = () => incomeRow(page, /Client 1/);

  await step('Open Payments and open the payment from its row', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await expect(row()).toContainText('Oct 8, 2026');
    await row().locator('button.hp-idoc-row').click();
    await expect(page).toHaveURL(new RegExp(`payment=${received.id}`));
    await expect(drawer.getByLabel('Collected on')).toHaveValue('08/10/2026');
  });

  await step('Pick an earlier day and save', async () => {
    await drawer.getByLabel('Collected on').fill('2026-10-02');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The server got receivedOn with If-Match, and the row shows the new day', async () => {
    const patch = api.last('PATCH', new RegExp(`^/v1/payments/${received.id}$`));
    expect(patch?.body).toEqual({ receivedOn: '2026-10-02' });
    expect(patch?.headers['if-match']).toBe('1');
    await expect(row()).toContainText('Oct 2, 2026');
  });
});

test('A settled entry lists its payment; changing that payment’s date shows on the entry', { tag: '@portal.income.redate-payment' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const entry = page.getByRole('dialog', { name: 'Change the date' });
  const paymentDrawer = page.getByRole('dialog', { name: 'Change the collected date' });
  const today = todayInJerusalem();

  await closeSavedCard(page);
  await step('Record payment in full on the Owed entry', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page, 'Client 1');
    const settle = page.getByRole('dialog', { name: /Record payment/ });
    await settle.getByRole('button', { name: 'Record payment' }).click();
    await expect(settle).toHaveCount(0);
  });

  await step('Open the settled entry: it lists its payment, received today', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await openRow(page, /Client 1/);
    await expect(entry.getByText('Collected on this entry')).toBeVisible();
    await expect(entry.getByRole('button', { name: /500\.00/ })).toBeVisible();
  });

  await step('Open its payment line and pick an earlier day', async () => {
    await entry.getByRole('button', { name: /500\.00/ }).click();
    await expect(paymentDrawer).toBeVisible();
    await expect(paymentDrawer.getByLabel('Collected on')).toHaveValue(dmy(today));
    await paymentDrawer.getByLabel('Collected on').fill('2026-10-01');
    await paymentDrawer.getByRole('button', { name: 'Save' }).click();
    await expect(paymentDrawer).toHaveCount(0);
    expect(api.last('PATCH', /^\/v1\/payments\//)?.body).toEqual({ receivedOn: '2026-10-01' });
  });

  await step('Open the entry again: its payment line shows the new date', async () => {
    await incomeRow(page, /Client 1/).locator('button.hp-idoc-row').click();
    await expect(entry.getByRole('button', { name: /Oct 1, 2026/ })).toBeVisible();
  });
});

test('A payment’s date stops at the profile’s today, and a later date is refused at the field without a request', { tag: '@portal.income.redate-no-future' }, async ({ page, step }) => {
  const received = receivedEntry();
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, payments: [received] });
  const drawer = page.getByRole('dialog', { name: 'Change the collected date' });

  await step('Open a Received payment', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments?payment=${received.id}`);
    await expect(drawer.getByLabel('Collected on')).toHaveAttribute('max', todayInJerusalem());
  });

  await step('Type tomorrow and save', async () => {
    await drawer.getByLabel('Collected on').fill(dayAfter(todayInJerusalem()));
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText(/The date can.t be later than today/)).toBeVisible();
    expect(api.calls('PATCH', /^\/v1\/payments\//)).toHaveLength(0);
  });
});

test('An Owed entry moves past its due date and the due date moves with it; ten years ahead is the limit', { tag: '@portal.income.redate-owed-future' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const drawer = page.getByRole('dialog', { name: 'Change the date' });

  await step('Open the Owed entry (due Nov 15, 2026)', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables?income=${owed.id}`);
    await expect(drawer.getByText('Due Nov 15, 2026 — stays as it is')).toBeVisible();
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveAttribute('max', ceilingOf(todayInJerusalem()));
  });

  await step('Type a day more than ten years ahead and save', async () => {
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill(dayAfter(ceilingOf(todayInJerusalem())));
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText(/The date can.t be more than ten years ahead/)).toBeVisible();
    expect(api.calls('PATCH', /^\/v1\/income\//)).toHaveLength(0);
  });

  await step('Type 2026-12-01 and save', async () => {
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill('2026-12-01');
    await expect(drawer.getByText('Due Jan 15, 2027 — moves with the new date')).toBeVisible();
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('PATCH', /^\/v1\/income\//)?.body).toEqual({ occurredOn: '2026-12-01' });
  });
});

test('A date changed on another device is refused on Save; the drawer refills with it and saving again works', { tag: '@portal.income.redate-conflict' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const drawer = page.getByRole('dialog', { name: 'Change the date' });

  await step('Open the Owed entry; meanwhile it is re-dated elsewhere', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables?income=${owed.id}`);
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('08/10/2026');
    api.redatedElsewhere(owed.id, '2026-10-05');
  });

  await step('Pick a day and save: refused, and the other device’s day is shown', async () => {
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill('2026-09-30');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('alert')).toContainText('This changed elsewhere');
    await expect(drawer.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('05/10/2026');
  });

  await step('Pick the day again and save: it goes through at the new version', async () => {
    await drawer.getByRole('textbox', { name: /^Date\b/ }).fill('2026-09-30');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('PATCH', /^\/v1\/income\//)?.headers['if-match']).toBe('2');
  });
});

test('A Malafat-fed profile offers no date change on the Owed list or Payments, even from a deep link', { tag: '@portal.income.redate-malafat-readonly' }, async ({ page, step }) => {
  const owed = receivable(51, { customerId: C1, gross: '500.00', origin: 'INSTALLMENT' });
  const paid = payment(52, { customerId: C1, amount: '500.00', allocations: [allocation(53, { receivableId: owed.id, projectId: owed.projectId ?? C1, amount: '500.00', left: '0.00' })] });
  const api = new FakeApi({ profiles: [malafatFirm()], clients: 1, receivables: [owed], payments: [paid] });

  await step('Open the firm’s Owed list at ?income=', async () => {
    await api.open(page, `/p/${FIRM}/receivables?income=${owed.id}`);
    const table = page.getByRole('table', { name: 'To collect' });
    await expect(table).toBeVisible();
    await expect(table.locator('button.row-link')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await step('Open its Payments at ?payment=', async () => {
    await api.open(page, `/p/${FIRM}/payments?payment=${paid.id}`);
    const table = page.getByRole('table', { name: 'Collected' });
    await expect(table).toBeVisible();
    await expect(table.locator('button.row-link')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test('Add income in JOD from the Owed list; it saves at 3 decimals, shows JOD, and the currency filter finds it (MUT-388)', { tag: '@portal.income.currency-jod' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, receivables: [receivable(90, { customerId: customer(1).id, gross: '100.00' })] });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await closeSavedCard(page);
  await step('Open the Owed list and choose + Add income', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await expect(drawer).toBeVisible();
  });

  await step('Open More details, check the Currency list, choose JOD, type 1,250.505, and pick Client 1', async () => {
    await drawer.getByRole('button', { name: /More details/ }).click();
    await expect(drawer.getByLabel('Currency').locator('option')).toHaveText(['USD', 'ILS', 'EUR', 'JOD']);
    await drawer.getByLabel('Currency').selectOption('JOD');
    await drawer.getByLabel('Amount').fill('1,250.505');
    await pickClient(page, 'Client', 'Client 1');
  });

  await step('Save income', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    const post = api.last('POST', /^\/v1\/income$/);
    expect(post?.body).toMatchObject({ currency: 'JOD', amount: '1250.505' });
  });

  await step('The row shows JOD, and the currency filter finds it', async () => {
    await expect(incomeRow(page, /Client 1/)).toContainText('1,250.505');
    await page.getByLabel('Currency').selectOption('JOD');
    await expect(page).toHaveURL(/currency=JOD/);
    await expect(incomeRow(page, /Client 1/)).toBeVisible();
  });

  await step('Filtering by a different currency hides it', async () => {
    await page.getByLabel('Currency').selectOption('USD');
    await expect(page.getByText('Nothing matches these filters.')).toBeVisible();
  });
});

test('Add income for a client that isn\'t there yet, with Add client in the picker; a Malafat-fed profile never offers it', { tag: '@portal.income.add-client' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio'), malafatFirm()], clients: 1 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await closeSavedCard(page);
  await step('On your own profile, + Add income, Owed, and type a client nobody has', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await drawer.getByRole('radio', { name: 'To collect' }).click();
    await drawer.getByLabel('Client').fill('Ramallah Bakery');
    await expect(drawer.getByRole('option', { name: /Add client.*Ramallah Bakery/ })).toBeVisible();
  });

  await step('Choose Add client: Ramallah Bakery: the full Add client form opens with the name, and nothing is created yet', async () => {
    await drawer.getByRole('option', { name: /Add client.*Ramallah Bakery/ }).click();
    const form = page.getByRole('dialog', { name: 'Add a client' });
    await expect(form).toBeVisible();
    await expect(form.getByLabel('Name')).toHaveValue('Ramallah Bakery');
    expect(api.last('POST', /^\/v1\/customers$/)).toBeUndefined();
  });

  await step('Save the form: the client is created with its type, picked in the drawer with the draft kept; type 900 and save', async () => {
    await page.getByRole('dialog', { name: 'Add a client' }).getByRole('button', { name: 'Add' }).click();
    await expect(page.getByRole('dialog', { name: 'Add a client' })).toHaveCount(0);
    await expect(drawer.getByLabel('Client')).toHaveValue('Ramallah Bakery');
    await expect(drawer.getByRole('radio', { name: 'To collect' })).toBeChecked();
    const created = api.last('POST', /^\/v1\/customers$/);
    expect(created?.body).toMatchObject({ name: 'Ramallah Bakery', kind: 'PERSON' });
    expect(created?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(created?.headers['x-mutaba3a-profile']).toBe(OFFICE_A);
    await drawer.getByLabel('Amount').fill('900');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The income went to the server for the new client, and is listed under it', async () => {
    const income = api.last('POST', /^\/v1\/income$/);
    expect((income?.body as { customerId?: string }).customerId).toBe(customer(1).id);
    await expect(incomeRow(page, /Ramallah Bakery/)).toContainText('900.00');
  });

  await step('On the Malafat-fed profile, the expense drawer\'s client list offers no Add client', async () => {
    await page.goto(`/p/${FIRM}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    const expense = page.getByRole('dialog', { name: 'Record expense' });
    await expense.getByRole('switch', { name: 'Assign to a customer' }).click();
    await expense.getByLabel(/^(Client|Customer)/).fill('Ramallah Bakery');
    await expect(expense.getByRole('option', { name: /Add client/ })).toHaveCount(0);
  });
});

test('Add income on a matter that isn\'t there yet: offered at once, created for the chosen client; a Malafat-fed profile never offers it', { tag: '@portal.income.add-matter' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio'), malafatFirm()], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });
  const matter = drawer.getByLabel('Project (optional)');

  await closeSavedCard(page);
  await step('On your own profile, + Add income, Owed, More details, and type a matter with no client chosen', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await drawer.getByRole('radio', { name: 'To collect' }).click();
    await drawer.getByRole('button', { name: /More details/ }).click();
    await matter.fill('Lease dispute');
    // projects_v2: a project needs no customer, so it can be added at once
    await expect(drawer.getByRole('option', { name: /New project: Lease dispute/ })).toBeVisible();
    expect(api.last('POST', /^\/v1\/projects$/)).toBeFalsy();
  });

  await step('Pick Client 2, then choose Add matter: Lease dispute', async () => {
    await pickClient(page, 'Client', 'Client 2');
    await matter.fill('Lease dispute');
    await drawer.getByRole('option', { name: /New project: Lease dispute/ }).click();
    await expect(matter).toHaveValue('Lease dispute');
    const created = api.last('POST', /^\/v1\/projects$/);
    expect(created?.body).toEqual({ customerId: C2, name: 'Lease dispute' });
    expect(created?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(created?.headers['x-mutaba3a-profile']).toBe(OFFICE_A);
  });

  await step('Type 900 and save: the income names the new matter', async () => {
    await drawer.getByLabel('Amount').fill('900');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    const income = api.last('POST', /^\/v1\/income$/);
    // the list names no project; the income carries the one just made
    expect((income?.body as { projectId?: string }).projectId).toBeTruthy();
    await expect(incomeRow(page, /Client 2/)).toContainText('900.00');
  });

  await step('On the Malafat-fed profile, the expense drawer\'s matter list offers no Add matter', async () => {
    await page.goto(`/p/${FIRM}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    const expense = page.getByRole('dialog', { name: 'Record expense' });
    await expense.getByRole('switch', { name: 'Assign to a customer' }).click();
    const matterField = expense.getByLabel(/^Project/);
    // The list opens on the matters already there (so an Add row would show), then a new name gets none
    await matterField.fill('Lease');
    await expect(expense.getByRole('option', { name: /Lease dispute/ })).toBeVisible();
    await matterField.fill('Lease appeal');
    await expect(expense.getByRole('option', { name: /Lease dispute/ })).toHaveCount(0);
    await expect(expense.getByRole('option', { name: /New project/ })).toHaveCount(0);
    await expect(expense.getByText('Choose a customer first to add a project.')).toHaveCount(0);
  });
});

test('Picking a matter with no client fills the client, and each matter names its client', { tag: '@portal.income.matter-fills-client' }, async ({ page, step }) => {
  const api = new FakeApi({ invoicing: true,
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    projects: [project(1, C1, 'Retainer'), project(2, C2, 'Retainer')],
  });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('+ Add income, Owed, More details, open Matter with no client chosen', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await drawer.getByRole('radio', { name: 'To collect' }).click();
    await drawer.getByRole('button', { name: /More details/ }).click();
    await drawer.getByLabel('Project (optional)').click();
    await expect(drawer.getByRole('option', { name: /Retainer/ })).toHaveText(['RetainerClient 1', 'RetainerClient 2']);
  });

  await step('Pick Client 2\'s Retainer: Client fills with Client 2', async () => {
    await drawer.getByRole('option', { name: /Retainer.*Client 2/ }).click();
    await expect(drawer.getByLabel('Client')).toHaveValue('Client 2');
    await expect(drawer.getByLabel('Project (optional)')).toHaveValue('Retainer');
  });

  await step('Change Client to Client 1: the drawer says the project is Client 2\'s', async () => {
    await pickClient(page, 'Client', 'Client 1');
    // projects_v2: the project stays, and the drawer says whose it is
    await expect(drawer.getByText('This project is for Client 2')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Use Client 2' })).toBeVisible();
  });
});

test('Add income switched from Owed to Received after opening More details still saves (MUT-408)', { tag: '@portal.income.switch-kind' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open the Owed list and choose + Add income: Owed is chosen', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await expect(drawer.getByRole('radio', { name: 'To collect' })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Type 500, pick Client 1, and open More details', async () => {
    await drawer.getByLabel('Amount').fill('500');
    await pickClient(page, 'Client', 'Client 1');
    await drawer.getByRole('button', { name: /More details/ }).click();
    await expect(drawer.getByLabel('Due date (optional)')).toBeVisible();
  });

  await step('Switch Kind to Received and choose Bank transfer', async () => {
    await drawer.getByRole('radio', { name: 'Collected' }).click();
    await expect(drawer.getByLabel('Due date (optional)')).toHaveCount(0);
    await drawer.getByRole('radio', { name: 'Bank transfer' }).click();
  });

  await step('Save income', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/Saved · .*500\.00.* collected from .*Client 1/);
  });

  await step('The server got Received with its method and none of the Owed-only fields', async () => {
    const post = api.last('POST', /^\/v1\/income$/);
    expect(post?.body).toEqual({ kind: 'received', amount: '500.00', currency: 'ILS', occurredOn: todayInJerusalem(), customerId: C1, method: 'BANK', offerAfterSaving: false });
  });
});

// ---- MUT-453: correcting money a person recorded ----

test('A payment on the wrong job is reversed with a reason; the entry is owed again and the payment says why', { tag: '@portal.income.reverse-payment' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const paymentDrawer = page.getByRole('dialog', { name: 'Change the collected date' });
  const reverseDrawer = page.getByRole('dialog', { name: /^Reverse payment/ });

  await closeSavedCard(page);
  await step('Record payment in full on the Owed entry', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page, 'Client 1');
    const settle = page.getByRole('dialog', { name: /Record payment/ });
    await settle.getByRole('button', { name: 'Record payment' }).click();
    await expect(settle).toHaveCount(0);
  });

  await step('Open that payment from Payments and choose Reverse payment', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await openRow(page, /Client 1/);
    await page.getByRole('dialog', { name: 'Change the date' }).getByRole('button', { name: /500\.00/ }).click();
    await paymentDrawer.getByRole('button', { name: 'Reverse payment' }).click();
    await expect(reverseDrawer).toBeVisible();
  });

  await step('Give the reason "Applied to the wrong job" and confirm', async () => {
    await reverseDrawer.getByLabel('Reason').fill('Applied to the wrong job');
    await reverseDrawer.getByRole('button', { name: 'Reverse payment' }).click();
    await expect(reverseDrawer).toHaveCount(0);
    const sent = api.last('POST', /^\/v1\/payments\/[^/]+\/reverse$/);
    expect(sent?.body).toEqual({ reason: 'Applied to the wrong job' });
    expect(sent?.headers['idempotency-key']).toBeTruthy();
    await expect(page.getByTestId('toast-live')).toContainText('Payment reversed');
  });

  await step('The entry’s payment reads Reversed and says why; the entry is open again', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await openRow(page, /Client 1/);
    const entry = page.getByRole('dialog', { name: 'Change the date' });
    await expect(entry.getByText(/Reversed on .* · Applied to the wrong job/)).toBeVisible();
    await entry.getByRole('button', { name: /500\.00/ }).click();
    const shown = page.getByRole('dialog', { name: 'Payment' });
    await expect(shown.getByText(/Reversed on .* · Applied to the wrong job/)).toBeVisible();
    await expect(shown.getByRole('button', { name: 'Reverse payment' })).toHaveCount(0);
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await openRow(page, /Client 1/);
    await expect(page.getByTestId('record-payment-open')).toBeVisible();
  });

  await step('Choose Reversed on Income: the payment is found there and says why', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByRole('tab', { name: 'Reversed' }).click();
    await expect(page).toHaveURL(/state=reversed/);
    await page.getByRole('cell', { name: 'Client 1' }).click();
    await expect(page.getByRole('dialog', { name: 'Payment' }).getByText(/Reversed on .* · Applied to the wrong job/)).toBeVisible();
  });
});

test('A payment a receipt was issued for can\'t be reversed; the portal says to issue a credit note first and nothing changes (MUT-709)', { tag: '@portal.income.reverse-receipted' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const paymentDrawer = page.getByRole('dialog', { name: 'Change the collected date' });
  const reverseDrawer = page.getByRole('dialog', { name: /^Reverse payment/ });

  await closeSavedCard(page);
  await step('Record payment in full on the Owed entry; a receipt stands on it on the server', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page, 'Client 1');
    const settle = page.getByRole('dialog', { name: /Record payment/ });
    await settle.getByRole('button', { name: 'Record payment' }).click();
    await expect(settle).toHaveCount(0);
    // MUT-709: the server refuses to reverse a payment an issued receipt or tax invoice/receipt stands on.
    api.once('POST', /^\/v1\/payments\/[^/]+\/reverse$/, apiError(409, 'CONFLICT', { reason: 'HAS_DOCUMENT' }));
  });

  await step('Open that payment from Payments, choose Reverse payment, give a reason and confirm', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await openRow(page, /Client 1/);
    await page.getByRole('dialog', { name: 'Change the date' }).getByRole('button', { name: /500\.00/ }).click();
    await paymentDrawer.getByRole('button', { name: 'Reverse payment' }).click();
    await expect(reverseDrawer).toBeVisible();
    await reverseDrawer.getByLabel('Reason').fill('Applied to the wrong job');
    await reverseDrawer.getByRole('button', { name: 'Reverse payment' }).click();
  });

  await step('The toast says to issue a credit note first; the payment is not reversed', async () => {
    await expect(page.getByRole('alert')).toContainText('Issue a credit note first');
    await api.open(page, `/p/${OFFICE_A}/owed`);
    const row = incomeRow(page, /Client 1/);
    await expect(row.getByTestId('income-row-state')).toHaveText('Collected');
  });
});

test('Reduce amount owed by part of what is left; the entry shows what stays owed and lists the credit', { tag: '@portal.income.credit-owed' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const entry = page.getByRole('dialog', { name: 'Change the date' });
  const reduce = page.getByRole('dialog', { name: 'Reduce amount to collect' });

  await closeSavedCard(page);
  await step('Open the Owed entry from the Owed list and choose Reduce amount owed', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await incomeRow(page, /Client 1/).locator('button.hp-idoc-row').click();
    await entry.getByRole('button', { name: 'Reduce amount to collect' }).click();
    await expect(reduce).toBeVisible();
  });

  await step('Type 200 and the reason "Agreed a lower fee", then Reduce', async () => {
    await reduce.getByLabel('Reduce by (ILS)').fill('200');
    await expect(reduce.getByText(/300\.00.* left after this/)).toBeVisible();
    await reduce.getByLabel('Reason').fill('Agreed a lower fee');
    await reduce.getByRole('button', { name: 'Reduce' }).click();
    await expect(reduce).toHaveCount(0);
    const sent = api.last('POST', /^\/v1\/receivables\/[^/]+\/credits$/);
    expect(sent?.body).toEqual({ amount: '200.00', reason: 'Agreed a lower fee' });
    expect(sent?.headers['idempotency-key']).toBeTruthy();
  });

  await step('The entry shows 300.00 outstanding and lists the credit', async () => {
    const row = incomeRow(page, /Client 1/);
    await expect(row).toContainText('300.00');
    await row.locator('button.hp-idoc-row').click();
    await expect(entry.getByText('Credits')).toBeVisible();
    await expect(entry.getByText(/200\.00.* · Agreed a lower fee/)).toBeVisible();
  });
});

test('Reducing by more than is left is refused at the field; a smaller server figure is shown as the new maximum', { tag: '@portal.income.credit-over-outstanding' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const reduce = page.getByRole('dialog', { name: 'Reduce amount to collect' });

  await step('Open the Owed entry and choose Reduce amount owed', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables?income=${owed.id}`);
    await page.getByRole('dialog', { name: 'Change the date' }).getByRole('button', { name: 'Reduce amount to collect' }).click();
    await expect(reduce).toBeVisible();
  });

  await step('Type 600 with a reason and Reduce', async () => {
    await reduce.getByLabel('Reduce by (ILS)').fill('600');
    await reduce.getByLabel('Reason').fill('Typo');
    await reduce.getByRole('button', { name: 'Reduce' }).click();
    await expect(reduce.getByText(/Exceeds what's left/)).toBeVisible();
    expect(api.last('POST', /\/credits$/)).toBeUndefined();
  });

  await step('Type 200 while the server has only 100 left, and Reduce', async () => {
    api.once('POST', /\/credits$/, apiError(422, 'VALIDATION_FAILED', { reason: 'CREDIT_EXCEEDS_OUTSTANDING', outstanding: '100.00' }));
    await reduce.getByLabel('Reduce by (ILS)').fill('200');
    await reduce.getByRole('button', { name: 'Reduce' }).click();
    await expect(reduce.getByText(/more than what’s left now \(.*100\.00.*\)/)).toBeVisible();
    await expect(reduce).toBeVisible();
  });
});

test('Cancel amount owed credits everything left; the entry reads Cancelled', { tag: '@portal.income.cancel-owed' }, async ({ page, step }) => {
  const owed = owedEntry();
  const api = new FakeApi({ invoicing: true, profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, receivables: [owed] });
  const cancel = page.getByRole('dialog', { name: 'Cancel amount to collect' });

  await closeSavedCard(page);
  await step('Open the Owed entry and choose Cancel amount owed', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await incomeRow(page, /Client 1/).locator('button.hp-idoc-row').click();
    await page.getByRole('dialog', { name: 'Change the date' }).getByRole('button', { name: 'Cancel amount to collect' }).click();
    await expect(cancel).toBeVisible();
    await expect(cancel.getByText(/Everything left to collect \(.*500\.00.*\) is cancelled/)).toBeVisible();
  });

  await step('Give the reason "Client dropped the job" and confirm', async () => {
    await cancel.getByLabel('Reason').fill('Client dropped the job');
    await cancel.getByRole('button', { name: 'Cancel amount to collect' }).click();
    await expect(cancel).toHaveCount(0);
    expect(api.last('POST', /\/credits$/)?.body).toEqual({ amount: '500.00', reason: 'Client dropped the job' });
    await expect(page.getByTestId('toast-live')).toContainText('Amount to collect cancelled');
  });

  await step('Nothing is left of it on Income', async () => {
    // MUT-2539: an entry cancelled in full is no row of the one list any more
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByRole('heading', { name: 'No income yet.' })).toBeVisible();
  });
});

test('A Malafat-fed profile offers no correction, even from a deep link', { tag: '@portal.income.correct-malafat-readonly' }, async ({ page, step }) => {
  const owed = receivable(61, { customerId: C1, gross: '500.00', origin: 'INSTALLMENT' });
  const paid = payment(62, { customerId: C1, amount: '200.00', allocations: [allocation(63, { receivableId: owed.id, projectId: owed.projectId ?? C1, amount: '200.00', left: '300.00' })] });
  const api = new FakeApi({ profiles: [malafatFirm()], clients: 1, receivables: [owed], payments: [paid] });

  await step('Open the firm’s Payments at ?payment=', async () => {
    await api.open(page, `/p/${FIRM}/payments?payment=${paid.id}`);
    await expect(page.getByRole('table', { name: 'Collected' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reverse payment' })).toHaveCount(0);
  });

  await step('Open the firm’s Owed list at ?income=', async () => {
    await api.open(page, `/p/${FIRM}/receivables?income=${owed.id}`);
    await expect(page.getByRole('table', { name: 'To collect' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Reduce amount owed|Cancel amount owed/ })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------- MUT-1025: one payment for several entries

const settleClientApi = (entries: { n: number; gross: string; dueDate: string; title: string }[]) =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    receivables: entries.map((e) => receivable(e.n, { customerId: C1, gross: e.gross, dueDate: e.dueDate, postingDate: e.dueDate, title: e.title })),
    customerSummaries: [
      customerSummary(C1, {
        currency: 'ILS',
        outstanding: entries.reduce((sum, e) => sum + Number(e.gross), 0).toFixed(2),
        overdue: '0.00',
        status: 'OUTSTANDING',
        matters: [],
      }),
    ],
  });

test('Record payment on a client’s page pays three open entries oldest first; ₪7,400 pays two and part of the third, as one payment', { tag: '@portal.income.settle-client-oldest-first' }, async ({ page, step }) => {
  const api = settleClientApi([
    { n: 51, gross: '3000.00', dueDate: '2026-11-30', title: 'November fees' },
    { n: 52, gross: '3000.00', dueDate: '2026-09-30', title: 'September fees' },
    { n: 53, gross: '2000.00', dueDate: '2026-10-31', title: 'Annual reports' },
  ]);
  const drawer = page.getByRole('dialog', { name: /Record payment · .*8,000\.00.* left/ });
  const amount = drawer.getByLabel('Amount received (ILS)');
  const outcomes = drawer.getByTestId('settle-client-outcome');

  await step('Open the client and choose Record payment in the header', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Client 1' })).toBeVisible();
    await page.getByTestId('settle-client-open').click();
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(/settleClient=ILS/);
    await expect(drawer.getByTestId('settle-client-row')).toHaveText([/September fees/, /Annual reports/, /November fees/]);
    for (const box of await drawer.getByTestId('settle-client-row').getByRole('checkbox').all()) await expect(box).toBeChecked();
    await expect(amount).toHaveValue('8000.00');
    await expect(drawer.getByRole('status')).toHaveText('Covers 3 entries');
    await expect(drawer.getByLabel('Collected on')).toHaveValue(dmy(todayInJerusalem()));
    await expect(drawer.getByRole('radio', { name: 'Bank transfer' })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Type 7,400', async () => {
    await amount.fill('7,400');
    await expect(outcomes).toHaveText(['Collected in full', 'Collected in full', /2,400\.00.* now · .*600\.00.* left/]);
    await expect(drawer.getByRole('status')).toHaveText('Covers 3 entries');
  });

  await step('Choose Record ₪7,400.00', async () => {
    await drawer.getByRole('button', { name: /^Record .*7,400\.00/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/Payment recorded · .*7,400\.00.* · 3 entries/);
  });

  await step('One request carried the split with an Idempotency-Key', async () => {
    const post = api.last('POST', /^\/v1\/receivables\/settle$/);
    expect(post?.body).toEqual({
      customerId: C1,
      currency: 'ILS',
      paidAt: todayInJerusalem(),
      method: 'BANK',
      offerAfterSaving: false,
      allocations: [
        { receivableId: receivable(52, { customerId: C1, gross: '0' }).id, amount: '3000.00' },
        { receivableId: receivable(53, { customerId: C1, gross: '0' }).id, amount: '2000.00' },
        { receivableId: receivable(51, { customerId: C1, gross: '0' }).id, amount: '2400.00' },
      ],
    });
    expect(post?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  await step('The ledger card shows the payment line and the balance drops to ₪600.00', async () => {
    const card = page.getByTestId('ledger-card');
    await expect(card.getByTestId('ledger-line').filter({ hasText: /7,400\.00/ })).toHaveCount(1);
    await expect(card.getByTestId('ledger-closing')).toContainText('600.00');
  });
});

test('More than the selected entries owe can’t be recorded; the line offers Select more entries, or recording the extra as received', { tag: '@portal.income.settle-client-blocked-excess' }, async ({ page, step }) => {
  const api = settleClientApi([
    { n: 61, gross: '3000.00', dueDate: '2026-09-30', title: 'September fees' },
    { n: 62, gross: '2000.00', dueDate: '2026-10-31', title: 'Annual reports' },
  ]);
  const drawer = page.getByRole('dialog', { name: /Record payment/ });
  const amount = drawer.getByLabel('Amount received (ILS)');
  const second = drawer.getByTestId('settle-client-row').nth(1).getByRole('checkbox');

  await step('Open the client and choose Record payment', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    await page.getByTestId('settle-client-open').click();
    await expect(amount).toHaveValue('5000.00');
  });

  await step('Unselect the second entry and type 4,000', async () => {
    await second.uncheck();
    await expect(drawer.getByTestId('settle-client-outcome').nth(1)).toHaveText('Skipped');
    await amount.fill('4,000');
    await expect(drawer.getByRole('status')).toContainText(/1,000\.00.* more than the selected entries owe/);
    await expect(drawer.getByRole('button', { name: 'Record payment' })).toBeDisabled();
  });

  await step('Choose Select more entries and select it again, then type 5,600', async () => {
    await drawer.getByRole('button', { name: 'Select more entries' }).click();
    await expect(second).toBeFocused();
    await second.check();
    await amount.fill('5,600');
    await expect(drawer.getByRole('status')).toContainText(/600\.00.* more than the selected entries owe/);
  });

  await step('Choose Record the extra ₪600.00 as received', async () => {
    await drawer.getByRole('button', { name: /Record the extra .*600\.00.* as collected/ }).click();
    const income = page.getByRole('dialog', { name: 'New income' });
    await expect(income).toBeVisible();
    await expect(income.getByRole('radio', { name: 'Collected' })).toHaveAttribute('aria-checked', 'true');
    expect(api.last('POST', /^\/v1\/receivables\/settle$/)).toBeUndefined();
  });
});

// ---------------------------------------------------------------- MUT-412: apply money received earlier

test('A client’s loose ₪1,500 is applied to the two oldest of three open entries; the rest of the list and the pill follow', { tag: '@portal.income.apply-received' }, async ({ page, step }) => {
  const MONEY = payment(81, { customerId: C1, amount: '1500.00', receivedOn: '2026-11-28', mine: true });
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    receivables: [
      receivable(73, { customerId: C1, gross: '800.00', dueDate: '2026-11-30', postingDate: '2026-11-30', title: 'November fees' }),
      receivable(71, { customerId: C1, gross: '900.00', dueDate: '2026-09-30', postingDate: '2026-09-30', title: 'September fees' }),
      receivable(72, { customerId: C1, gross: '600.00', dueDate: '2026-10-31', postingDate: '2026-10-31', title: 'October fees' }),
    ],
    payments: [MONEY],
    customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '2300.00', overdue: '0.00', status: 'OUTSTANDING', matters: [] })],
  });
  const drawer = page.getByRole('dialog', { name: 'Apply received money' });
  const pill = page.getByTestId('ledger-loose');

  await step('Open the client: the ledger card says ₪1,500.00 is not yet applied', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    await expect(pill).toContainText(/1,500\.00.* not yet applied/);
  });

  await step('Choose Apply on the pill', async () => {
    await pill.getByRole('button', { name: 'Apply' }).click();
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`applyPayment=${MONEY.id}`));
    await expect(drawer.getByTestId('settle-apply-amount')).toContainText(/1,500\.00.* · Collected/);
    await expect(drawer.getByLabel('Collected on')).toHaveCount(0);
    await expect(drawer.getByTestId('settle-client-row')).toHaveText([/September fees/, /October fees/, /November fees/]);
    await expect(drawer.getByTestId('settle-client-outcome')).toHaveText(['Collected in full', 'Collected in full', 'Not reached']);
  });

  await step('Choose Apply ₪1,500.00', async () => {
    await drawer.getByRole('button', { name: /^Apply .*1,500\.00/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/Applied · .*1,500\.00.* · 2 entries/);
  });

  await step('One request carried the split to the payment, with an Idempotency-Key', async () => {
    const post = api.last('POST', new RegExp(`^/v1/payments/${MONEY.id}/apply$`));
    expect(post?.body).toEqual({
      allocations: [
        { receivableId: receivable(71, { customerId: C1, gross: '0' }).id, amount: '900.00' },
        { receivableId: receivable(72, { customerId: C1, gross: '0' }).id, amount: '600.00' },
      ],
      offerAfterSaving: false,
    });
    expect(post?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  await step('Nothing is left unapplied: the pill is gone, and only November fees is still offered', async () => {
    await expect(pill).toHaveCount(0);
    await page.getByTestId('settle-client-open').click();
    const record = page.getByRole('dialog', { name: /Record payment/ });
    await expect(record.getByTestId('settle-client-row')).toHaveText([/November fees/]);
    await expect(record.getByRole('radio', { name: 'New transfer' })).toHaveCount(0);
  });
});

test('Applying part of the money leaves the rest unapplied, and the pill shrinks', { tag: '@portal.income.apply-received-partial' }, async ({ page, step }) => {
  const MONEY = payment(91, { customerId: C1, amount: '1500.00', receivedOn: '2026-11-28', mine: true });
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    receivables: [receivable(95, { customerId: C1, gross: '900.00', dueDate: '2026-09-30', postingDate: '2026-09-30', title: 'September fees' })],
    payments: [MONEY],
    customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '900.00', overdue: '0.00', status: 'OUTSTANDING', matters: [] })],
  });
  const drawer = page.getByRole('dialog', { name: 'Apply received money' });

  await step('Open Apply: ₪600.00 stays unapplied', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?settleClient=ILS&applyPayment=${MONEY.id}`);
    await expect(drawer.getByRole('status')).toContainText(/600\.00.* stays unapplied/);
  });

  await step('Choose Apply ₪900.00', async () => {
    await drawer.getByRole('button', { name: /^Apply .*900\.00/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/Applied · .*900\.00.* · 1 entry/);
  });
});

// ---- MUT-1413: Income is one page with views ----

test('Income is one page: Owed, Received, To issue and Documents are its views, the old addresses redirect, and an Owed row offers Issue', { tag: '@portal.income.views' }, async ({ page, step }) => {
  const C1 = customer(0).id;
  const owed = receivable(1, { customerId: C1, gross: '900.00' });
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    invoicing: 'ready',
    receivables: [owed],
    payments: [payment(1, { customerId: C1, amount: '500.00' })],
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: owed.id, number: 'CHG-2026-0001' }, customerId: C1, amount: '900.00', date: '2026-12-01' }, { kind: 'RECEIPT', entry: { kind: 'received', id: 'e0000000-0000-4000-8000-000000000002', number: 'PAY-2026-0002' }, customerId: C1, amount: '500.00', date: '2026-12-01' }],
  });
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });

  await step('Open Income: one list, with the entry to collect and the money collected', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveText(['All', 'To collect', 'Collected', 'To issue', 'Written off', 'Reversed']);
    await expect(tab('All')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('income-row')).toHaveCount(2);
  });

  await step('Choose To collect, Collected and To issue: each is a state of the same page', async () => {
    await tab('To collect').click();
    await expect(page).toHaveURL(/state=to-collect/);
    await expect(page.getByTestId('income-row')).toContainText('900.00');
    await tab('Collected').click();
    await expect(page).toHaveURL(/state=collected/);
    await expect(page.getByTestId('income-row')).toContainText('500.00');
    await tab('To issue').click();
    await expect(page).toHaveURL(/state=to-issue/);
    await expect(page.getByTestId(/^due-row-/)).toHaveCount(2);
  });

  await step('The old addresses land on their state of the list', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments?status=POSTED`);
    await expect(tab('Collected')).toHaveAttribute('aria-selected', 'true');
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    await expect(tab('To issue')).toHaveAttribute('aria-selected', 'true');
  });

  await step('Open the owed entry and choose Issue document: the issue drawer opens', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await openRow(page, /900\.00/);
    await page.getByTestId('entry-issue-document').click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
  });
  await step('The old address of the settled entries lands on Collected', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables?status=SETTLED`);
    await expect(tab('Collected')).toHaveAttribute('aria-selected', 'true');
  });
});

test('Owed on a profile that charges VAT: Before VAT first, the total shown as typed, the choice sent', { tag: '@portal.income.owed-vat-choice' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), owedVat: { owedVatDefault: false, owedVatRateBasisPoints: 1800 } }], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open Add income, choose Owed and type 1,000', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await drawer.getByRole('radio', { name: 'To collect' }).click();
    await drawer.getByLabel('Amount').fill('1000');
    await expect(drawer.getByRole('checkbox', { name: 'VAT included' })).not.toBeChecked();
    await expect(drawer.getByTestId('owed-vat-preview')).toContainText('1,180.00');
  });

  await step('Tick VAT included, then untick it, and save', async () => {
    await drawer.getByRole('checkbox', { name: 'VAT included' }).check();
    await expect(drawer.getByTestId('owed-vat-preview')).toContainText('847.46');
    await drawer.getByRole('checkbox', { name: 'VAT included' }).uncheck();
    await pickClient(page, /^Client/, 'Client 1');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    // The fixture's save-moment handler (qa.ts) confirms the hold; a second explicit click would wait for a confirm that is gone.
    await expect.poll(() => api.calls('POST', /^\/v1\/income$/).length, { timeout: 10_000 }).toBe(1);
  });

  expect(api.last('POST', /^\/v1\/income$/)?.body).toMatchObject({ kind: 'owed', amount: '1000.00', pricesIncludeVat: false });
});

test('Owed on an exempt dealer: no VAT choice is shown or sent', { tag: '@portal.income.owed-exempt-no-vat' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), owedVat: { owedVatDefault: null, owedVatRateBasisPoints: null } }], clients: 2 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open Add income and choose Owed', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await drawer.getByRole('radio', { name: 'To collect' }).click();
    await drawer.getByLabel('Amount').fill('1000');
    await expect(drawer.getByRole('checkbox', { name: 'VAT included' })).toHaveCount(0);
  });

  await step('Save', async () => {
    await pickClient(page, /^Client/, 'Client 1');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    // The fixture's save-moment handler (qa.ts) confirms the hold; a second explicit click would wait for a confirm that is gone.
    await expect.poll(() => api.calls('POST', /^\/v1\/income$/).length, { timeout: 10_000 }).toBe(1);
  });

  expect(api.last('POST', /^\/v1\/income$/)?.body).not.toHaveProperty('pricesIncludeVat');
});

/** MUT-2031 (ADR-644): a personal profile keeps its words while the business ones are on for the person. Written with the build (sprint mode), not run. */
test('a personal profile keeps Owed and Received on Income while business_terms is on', { tag: '@portal.income.personal-words-unchanged' }, async ({ page, step }) => {
  const PERSONAL = 'b0000000-0000-4000-8000-000000000002';
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), { ...office(PERSONAL, 'Personal'), type: 'PERSONAL' }], clients: 2, extraFeatures: ['business_terms'] });

  await step('Switch to the personal profile while the server names business_terms', async () => {
    await api.open(page, `/p/${PERSONAL}/owed`, 'en');
  });

  await step('Open Income', async () => {
    await expect(page.getByRole('tab', { name: 'Owed' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Received' })).toBeVisible();
    await expect(page.getByText('To collect', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Collected', { exact: true })).toHaveCount(0);
  });
});

// MUT-2760: the list is where an owed entry marked Not for invoice is taken back.
test('An Owed marked not for invoice offers Needs a document on the Income list', { tag: '@portal.income.no-document-chip' }, async ({ page, step }) => {
  const C1 = customer(0).id;
  const owed = receivable(1, { customerId: C1, gross: '900.00' });
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    invoicing: 'ready',
    receivables: [owed],
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: owed.id, number: 'CHG-2026-0001' }, customerId: C1, amount: '900.00', date: '2026-12-01' }],
  });
  const dueRow = page.getByTestId(`due-row-${owed.id}`);

  await step('Open To issue, select the Owed entry and mark it Not for invoice', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed?state=to-issue`);
    await dueRow.getByRole('checkbox').click();
    await page.getByTestId('due-bulk-action').click();
    await page.getByRole('button', { name: 'Mark 1' }).click();
    await expect(dueRow).toHaveCount(0);
  });
  await step('Open All: the entry reads Without document and offers Needs a document', async () => {
    await page.getByRole('tab', { name: 'All', exact: true }).click();
    await expect(incomeRow(page, /900\.00/)).toContainText('Without document');
    await expect(incomeRow(page, /900\.00/).getByTestId('income-needs-document')).toHaveText('Needs a document');
  });
  await step('Choose Needs a document: the mark is off and the amount stays', async () => {
    await page.getByTestId('income-needs-document').click();
    await expect.poll(() => api.last('POST', /^\/v1\/documents-due\/not-for-invoice$/)?.body).toEqual({ items: [{ kind: 'owed', id: owed.id }], value: false });
    await expect(page.getByTestId('income-needs-document')).toHaveCount(0);
    await expect(incomeRow(page, /900\.00/)).toBeVisible();
  });
  await step('Open To issue: the entry is back', async () => {
    await page.getByRole('tab', { name: 'To issue', exact: true }).click();
    await expect(dueRow).toBeVisible();
  });
});

/**
 * MUT-1652 (D9, D14) and MUT-1296: income with no document, on a business profile (business_terms, so Income is
 * Documents). Invoice copies and the Without document read are stubbed; the FakeApi does the rest.
 */
const DOC_PROFILE = { ...office(OFFICE_A, 'Nour Studio'), business: true };
const COPIES_ADDRESS = 'inv-7k2m9q4xwd3p@mtb3a.cloud';

test('Money received on a profile that issues elsewhere waits in To attach', { tag: '@portal.income.to-attach' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...DOC_PROFILE, issuesInvoicesElsewhere: true }], clients: 2, invoicing: 'ready', extraFeatures: ['business_terms', 'invoice_inbox', 'invoice_copies'] });
  let recorded = '';
  // As the server (MUT-1296): each payment with no invoice attached is one item with action ATTACH.
  await api.stub('**/v1/documents-due', (route) => {
    const waiting = recorded && api.calls('POST', /^\/v1\/issuing\/external-invoices$/).length === 0 && !route.request().url().includes('not-for-invoice');
    const item = { kind: 'RECEIPT', action: 'ATTACH', entry: { kind: 'received', id: recorded, number: 'PAY-2026-0001' }, customerId: C1, amount: '1200.00', currency: 'ILS', date: todayInJerusalem(), issuable: false, reason: null, appliesToDocumentId: null, hold: null };
    return route.fulfill({ json: { view: 'to-issue', groups: waiting ? [{ customerId: C1, privateSale: false, items: [item] }] : [], counts: { total: waiting ? 1 : 0, byKind: {} } } });
  });
  await api.stub('**/v1/invoice-copies', (route) => route.fulfill({ json: { address: COPIES_ADDRESS, enabled: true, lastReceivedAt: null } }));
  const drawer = page.getByRole('dialog', { name: 'New income' });
  const attach = page.getByRole('dialog', { name: 'Attach an invoice issued elsewhere' });
  const openToAttach = () => page.getByRole('tab', { name: 'To attach' }).click();

  await step('On a profile that issues elsewhere, record money received from a client', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.locator('[data-income-add]').click();
    await drawer.getByRole('radio', { name: 'Collected' }).click();
    await drawer.getByLabel('Amount').fill('1,200');
    await pickClient(page, /^Client/, 'Client 1');
    const [response] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST' && /\/v1\/income$/.test(r.url())), drawer.getByRole('button', { name: 'Save income' }).click()]);
    recorded = ((await response.json()) as { id: string }).id;
    // Polls, not web assertions: those would run the fixture’s save-moment handler on a confirm that is already leaving.
    await expect.poll(() => page.getByTestId('save-moment').count(), { timeout: 15_000 }).toBe(0);
    await expect.poll(() => drawer.count(), { timeout: 10_000 }).toBe(0);
  });
  await step('Open Income › To attach: the item offers Attach invoice, never Issue', async () => {
    await openToAttach();
    await expect(page.getByRole('tab', { name: 'To attach' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId(`due-attach-${recorded}`)).toHaveText('Attach invoice');
    await expect(page.getByRole('button', { name: 'Issue', exact: true })).toHaveCount(0);
  });
  await step('Choose Attach invoice, upload the PDF and confirm: the item is gone', async () => {
    await page.getByTestId(`due-attach-${recorded}`).click();
    await page.getByTestId('external-file').setInputFiles(new URL('../../fixtures/invoicing/external-invoice.pdf', import.meta.url).pathname);
    await expect(attach.getByLabel('Invoice number')).toHaveValue('3381');
    await page.getByTestId('external-attach').click();
    await expect(attach).toHaveCount(0);
    await expect(page.getByTestId(`due-row-${recorded}`)).toHaveCount(0);
  });
  await step('Open To attach again: nothing attached yet, with the ways to attach', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await openToAttach();
    await expect(page.getByTestId('due-empty')).toContainText('Nothing attached yet');
    const ways = page.getByTestId('ways-to-attach');
    for (const way of ['Scan', 'Photo', 'File or PDF', 'Forward by email']) await expect(ways).toContainText(way);
    await expect(ways.getByRole('textbox')).toHaveValue(COPIES_ADDRESS);
  });
});

test('Received income marked not for invoice sits under Without document until it needs one', { tag: '@portal.income.without-document' }, async ({ page, step }) => {
  const paid = payment(1, { customerId: C1, amount: '500.00', receivedOn: '2026-12-05', mine: true });
  const api = new FakeApi({
    profiles: [DOC_PROFILE], clients: 2, today: '2026-12-11', invoicing: 'ready', extraFeatures: ['business_terms'], payments: [paid],
    documentsDue: [{ kind: 'RECEIPT', entry: { kind: 'received', id: paid.id, number: 'PAY-2026-0001' }, customerId: C1, amount: '500.00', date: '2026-12-05' }],
  });
  const marked = () => (api.last('POST', /^\/v1\/documents-due\/not-for-invoice$/)?.body as { value?: boolean } | undefined)?.value === true;
  await api.stub('**/v1/income/without-document', (route) =>
    route.fulfill({
      json: {
        currencies: marked() ? [{ currency: 'ILS', total: '500.00', count: 1, categories: [] }] : [],
        items: marked() ? [{ id: paid.id, number: 'PAY-2026-0001', date: '2026-12-05', customerId: C1, amount: '500.00', currency: 'ILS' }] : [],
        nextCursor: null,
      },
    }),
  );
  const drawer = page.getByRole('dialog', { name: 'Without document' });

  await step('Mark a received payment Not for invoice', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    // An issuable row offers Issue; Not for invoice is on the selection bar (MUT-660).
    await page.getByTestId(`due-row-${paid.id}`).getByRole('checkbox').click();
    await page.getByTestId('due-bulk-action').click();
    await page.getByRole('button', { name: 'Mark 1' }).click();
    await expect(page.getByTestId(`due-row-${paid.id}`)).toHaveCount(0);
  });
  await step('Open Income, All: the Without document row shows its count and total', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByRole('tablist', { name: 'Income' }).getByRole('tab', { name: 'All' }).click();
    const row = page.getByTestId('bucket-row-income');
    await expect(row).toContainText('1 payment');
    await expect(row).toContainText('500.00');
    await row.click();
    await expect(page).toHaveURL(/withoutDocument=(1|true)/);
    await expect(drawer.getByTestId(`bucket-income-${paid.id}`)).toContainText('500.00');
  });
  await step('Choose Needs a document: the mark is off and the payment is back in To issue', async () => {
    await drawer.getByRole('button', { name: 'Needs a document' }).click();
    await expect.poll(() => api.last('POST', /^\/v1\/documents-due\/not-for-invoice$/)?.body).toMatchObject({ value: false });
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    await expect(page.getByTestId(`due-row-${paid.id}`)).toBeVisible();
  });
});
