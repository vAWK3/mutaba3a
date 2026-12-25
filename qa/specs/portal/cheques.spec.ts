import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, attachment, category, customerSummary, daysAfter, expense, libraryReceipt, payment, receivable, todayInJerusalem } from '../../support/portalApi';
import { stubBill } from '../../support/billsApi';
import type { StubCheque, StubChequeRead } from '../../support/chequesStub';
import { pickCategory } from '../../support/categoryPicker';

/**
 * Cheques received on the portal (MUT-1415, epic MUT-1401): photo first, read in place, typed last; one cheque rides
 * with its income, several are one bundle of one client; Received › To clear with Deposited, Cleared?, Bounced and
 * Undo. The in-memory API (qa/support/chequesStub.ts) answers the cheque routes the way the server does.
 */

const C1 = customer(0).id;
const TODAY = todayInJerusalem();
const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/cheques');
const photos = [1, 2, 3].map((n) => path.join(FIXTURES, `cheque-${n}.jpg`));

const read = (n: number, over: Partial<StubChequeRead['fields']> = {}, branchConfidence = 0.98): StubChequeRead => ({
  fields: { number: `00481${n}`, bankCode: '10', branch: '912', account: '165521', amount: '4500.00', currency: 'ILS', date: daysAfter(TODAY, 30 * n), payeeName: null, drawerName: 'Client 1', ...over },
  confidence: { number: 0.99, bankCode: 0.98, branch: branchConfidence, account: 0.96, amount: 0.95, date: 0.93, drawerName: 0.9 },
});

const row = (over: Partial<StubCheque> & Pick<StubCheque, 'id' | 'number' | 'maturityOn' | 'state'>): StubCheque => ({
  direction: 'RECEIVED', paymentId: null, bankCode: '10', branch: '912', account: '165521', amount: '4500.00', currency: 'ILS', drawerName: 'Client 1', version: 1, clientName: 'Client 1', ...over,
});

async function openCheque(page: import('@playwright/test').Page, api: FakeApi) {
  await api.open(page, `/p/${OFFICE_A}/payments`);
  await page.locator('[data-income-add]').click();
  const drawer = page.getByRole('dialog', { name: 'New income' });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: /More details/ }).click();
  await drawer.getByRole('radio', { name: 'Cheque' }).click();
  return drawer;
}

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

test('a cheque typed in: the drop zone first, Type it last, and the cheque goes with its income in one write', { tag: '@portal.cheques.type-it' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, cheques: {} });
  let drawer: Awaited<ReturnType<typeof openCheque>>;

  await step('Open Add income, open More details and choose Cheque', async () => {
    drawer = await openCheque(page, api);
    await expect(drawer.getByTestId('cheque-drop')).toBeVisible();
    await expect(drawer.getByTestId('cheque-type-it')).toBeVisible();
  });

  await step('Choose Type it and type the cheque', async () => {
    await drawer.getByTestId('cheque-type-it').click();
    const line = drawer.getByTestId('cheque-line-0');
    await line.getByLabel(/Cheque no\./).fill('4812');
    await line.getByLabel(/^Bank/).fill('12');
    await line.getByLabel(/^Branch/).fill('600');
    await line.getByLabel(/^Account/).fill('123456');
    await line.getByLabel(/^Due date/).fill(daysAfter(TODAY, 14));
    await line.getByLabel(/^Amount/).fill('1200');
    await expect(drawer.getByText('From the cheques')).toBeVisible();
  });

  await step('Save income and confirm', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
  });

  const post = api.last('POST', /^\/v1\/income$/);
  expect(post?.body).toMatchObject({ kind: 'received', amount: '1200.00', method: 'CHEQUE', cheque: { number: '4812', bankCode: '12', branch: '600', account: '123456', maturityOn: daysAfter(TODAY, 14) } });
  expect(post?.headers['idempotency-key']).toBeTruthy();
});

test('three cheque photos are read in place, the one Check this is fixed, and Save records one bundle', { tag: '@portal.cheques.upload-bundle' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, cheques: { reads: [read(1), read(2, {}, 0.7), read(3)] } });
  let drawer: Awaited<ReturnType<typeof openCheque>>;

  await step('Open Add income, pick the client and choose Cheque', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    drawer = page.getByRole('dialog', { name: 'New income' });
    const client = drawer.getByLabel('Client (optional)');
    await client.fill('Client 1');
    await drawer.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await drawer.getByRole('button', { name: /More details/ }).click();
    await drawer.getByRole('radio', { name: 'Cheque' }).click();
  });

  await step('Upload three cheque photos at once', async () => {
    await drawer.getByTestId('cheque-input').setInputFiles(photos);
    await expect(drawer.getByTestId('cheque-line-2')).toBeVisible();
    await expect(drawer.getByText('Check this')).toHaveCount(1);
    await drawer.getByTestId('cheque-line-0').getByRole('button', { name: /Details/ }).click();
    await expect(drawer.getByText('From the photo').first()).toBeVisible();
  });

  await step('Fix the one field marked Check this', async () => {
    await drawer.getByTestId('cheque-line-1').getByLabel(/^Branch/).fill('600');
    await expect(drawer.getByText('Check this')).toHaveCount(0);
  });

  await step('Save income and confirm', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/3 cheques recorded/);
  });

  const post = api.last('POST', /^\/v1\/cheque-bundles$/);
  const body = post?.body as { customerId: string; cheques: Array<{ number: string; amount: string; branch: string }> };
  expect(body.customerId).toBe(C1);
  expect(body.cheques.map((c) => c.amount)).toEqual(['4500.00', '4500.00', '4500.00']);
  expect(body.cheques[1]?.branch).toBe('600');
});

// MUT-2549: the Cheques page holds both lists; a row opens the cheque's record, with its next steps.
const chequeRow = (page: import('@playwright/test').Page, number: string) => page.getByRole('table', { name: 'Cheques' }).getByRole('row').filter({ hasText: number });
const closeRecord = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Close' }).first().click();

test('Received › To clear lists by due date, past due first, and asks Cleared? only after the due date', { tag: '@portal.cheques.to-clear' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    cheques: {
      rows: [
        row({ id: 'c0000000-0000-4000-8000-000000000001', number: '004811', maturityOn: daysAfter(TODAY, -3), state: 'DEPOSITED' }),
        row({ id: 'c0000000-0000-4000-8000-000000000002', number: '004812', maturityOn: daysAfter(TODAY, 20), state: 'IN_HAND' }),
        row({ id: 'c0000000-0000-4000-8000-000000000003', number: '004813', maturityOn: daysAfter(TODAY, 50), state: 'DEPOSITED' }),
      ],
    },
  });

  await step('Open Cheques: by due date, the past due one first and marked', async () => {
    await api.open(page, `/p/${OFFICE_A}/cheques`);
    const rows = page.getByRole('table', { name: 'Cheques' }).locator('tbody').getByRole('row');
    await expect(rows).toContainText(['004811', '004812', '004813']);
    await expect(chequeRow(page, '004811')).toContainText('Past due');
    await expect(chequeRow(page, '004812')).not.toContainText('Past due');
    await expect(page.getByTestId('cheque-totals')).toBeVisible();
  });

  await step('The deposited cheque past its due date can be marked cleared; the one due later offers only Returned', async () => {
    await chequeRow(page, '004811').click();
    await expect(page.getByTestId('cheque-record-clearAsk')).toBeVisible();
    await closeRecord(page);
    await chequeRow(page, '004813').click();
    await expect(page.getByTestId('cheque-record-bounce')).toBeVisible();
    await expect(page.getByTestId('cheque-record-clearAsk')).toHaveCount(0);
    await closeRecord(page);
  });

  await step('Press Deposited on the cheque in hand', async () => {
    await chequeRow(page, '004812').click();
    await page.getByTestId('cheque-record-deposit').click();
    await expect(page.getByTestId('toast-live')).toContainText('deposited');
    const post = api.last('POST', /\/v1\/cheques\/c0000000-0000-4000-8000-000000000002\/deposit$/);
    expect(post?.headers['if-match']).toBe('1');
  });
});

test('Bounced says the amount is owed again, and Undo takes it back', { tag: '@portal.cheques.bounce-undo' }, async ({ page, step }) => {
  const id = 'c0000000-0000-4000-8000-000000000001';
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, cheques: { rows: [row({ id, number: '004811', maturityOn: daysAfter(TODAY, 5), state: 'DEPOSITED' })] } });

  await step('Open the cheque on Cheques and press Returned', async () => {
    await api.open(page, `/p/${OFFICE_A}/cheques`);
    await chequeRow(page, '004811').click();
    await page.getByTestId('cheque-record-bounce').click();
    await page.getByTestId('bounce-reason-2').click();
    await page.getByTestId('bounce-save').click();
    await expect(page.getByTestId('toast-live')).toContainText('Marked as bounced');
    expect(api.last('POST', new RegExp(`/v1/cheques/${id}/bounce$`))?.headers['if-match']).toBe('1');
  });

  await step('Press Undo', async () => {
    await page.getByTestId('toast-live').getByRole('button', { name: 'Undo' }).click();
    await expect(chequeRow(page, '004811')).toContainText('Deposited');
    expect(api.last('POST', new RegExp(`/v1/cheques/${id}/undo-bounce$`))?.headers['if-match']).toBe('2');
  });
});

test('Bounced asks for the bank’s reason first: a reason is required, then the day and fee go with the bounce', { tag: '@portal.cheques.bounce-reason' }, async ({ page, step }) => {
  const id = 'c0000000-0000-4000-8000-000000000001';
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, cheques: { rows: [row({ id, number: '004811', maturityOn: daysAfter(TODAY, 5), state: 'DEPOSITED' })] } });

  await step('Open the cheque on Cheques and press Returned', async () => {
    await api.open(page, `/p/${OFFICE_A}/cheques`);
    await chequeRow(page, '004811').click();
    await page.getByTestId('cheque-record-bounce').click();
    await expect(page.getByRole('dialog', { name: 'Bounced cheque' })).toBeVisible();
  });

  await step('Mark as bounced stays on the drawer until a reason is picked', async () => {
    // aria-disabled, not disabled: the press is answered with the hint, so it is forced past Playwright's enabled check
    await expect(page.getByTestId('bounce-reason-2')).toBeVisible();
    await page.getByTestId('bounce-save').dispatchEvent('click');
    await expect(page.getByRole('dialog', { name: 'Bounced cheque' })).toBeVisible();
    await expect(page.getByText('Pick the bank’s reason')).toBeVisible();
  });

  await step('Pick a reason, type a fee and Mark as bounced', async () => {
    await page.getByTestId('bounce-reason-2').click();
    await page.getByTestId('bounce-fee').fill('25');
    await page.getByTestId('bounce-save').click();
    await expect(page.getByTestId('toast-live')).toContainText('Marked as bounced');
    const sent = api.last('POST', new RegExp(`/v1/cheques/${id}/bounce$`));
    expect(sent?.body).toMatchObject({ returnReasonCode: '2', bankFee: { amount: '25', currency: 'ILS', saveAsExpense: true } });
  });
});

test('an emailed cheque waits To confirm at the top; Confirm opens it prefilled and records it as Received', { tag: '@portal.cheques.email-to-confirm' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    cheques: { intakes: [{ id: 'd0000000-0000-4000-8000-000000000001', classifiedAs: 'CHEQUE_RECEIVED', fields: read(1).fields, confidence: read(1, {}, 0.7).confidence, customerId: C1, receivedOn: TODAY }] },
  });

  await step('Open Cheques', async () => {
    await api.open(page, `/p/${OFFICE_A}/cheques`);
    const group = page.getByTestId('to-confirm');
    await expect(group).toBeVisible();
    await expect(group.getByText('Client 1')).toBeVisible();
    await expect(group.getByText(/By email/)).toBeVisible();
  });

  await step('Confirm opens the review with only the unsure field open', async () => {
    await page.getByTestId('cheque-confirm-d0000000-0000-4000-8000-000000000001').click();
    const drawer = page.getByRole('dialog', { name: 'Confirm the cheque' });
    await expect(drawer.getByLabel('Client')).toHaveValue('Client 1');
    await expect(drawer.getByText('Check this')).toHaveCount(1);
    await drawer.getByLabel(/^Branch/).fill('600');
    await drawer.getByTestId('cheque-confirm-save').click();
    await expect(drawer).toHaveCount(0);
  });

  await step('It is Received, to clear', async () => {
    const post = api.last('POST', /\/v1\/cheques\/to-confirm\/d0000000-0000-4000-8000-000000000001\/confirm$/);
    expect(post?.body).toMatchObject({ customerId: C1, branch: '600', receivedOn: TODAY });
    expect(post?.headers['if-match']).toBe('1');
    await expect(page.getByTestId('to-confirm')).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Cheques' })).toContainText('Client 1');
  });
});

// ---- MUT-1825: what MUT-1415 left unbuilt ----------------------------------------------------------------------------

test('Deposited and Cleared each have an Undo that sends undo-deposit and undo-clear', { tag: '@portal.cheques.undo-deposit-clear' }, async ({ page, step }) => {
  const id = 'c0000000-0000-4000-8000-000000000001';
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, cheques: { rows: [row({ id, number: '004811', maturityOn: daysAfter(TODAY, -2), state: 'IN_HAND' })] } });

  await step('Open the cheque and press Deposited, then Undo', async () => {
    await api.open(page, `/p/${OFFICE_A}/cheques`);
    await chequeRow(page, '004811').click();
    await page.getByTestId('cheque-record-deposit').click();
    await expect(page.getByTestId('toast-live')).toContainText('deposited');
    await page.getByTestId('toast-live').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('cheque-record-deposit')).toBeVisible();
    expect(api.last('POST', new RegExp(`/v1/cheques/${id}/undo-deposit$`))?.headers['if-match']).toBe('2');
  });

  await step('Press Deposited again, then Cleared?, then Undo', async () => {
    await page.getByTestId('cheque-record-deposit').click();
    await expect(page.getByTestId('cheque-record-clearAsk')).toBeVisible();
    await page.getByTestId('cheque-record-clearAsk').click();
    await expect(page.getByTestId('toast-live')).toContainText('Cheque cleared');
    await page.getByTestId('toast-live').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('cheque-record-clearAsk')).toBeVisible();
    expect(api.last('POST', new RegExp(`/v1/cheques/${id}/undo-clear$`))?.headers['if-match']).toBe('5');
  });
});

test('a cheque on a bank outside the list takes its name typed, and the name goes with the cheque', { tag: '@portal.cheques.other-bank' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, cheques: {} });
  let drawer: Awaited<ReturnType<typeof openCheque>>;

  await step('Open Add income, choose Cheque and Type it', async () => {
    drawer = await openCheque(page, api);
    await drawer.getByTestId('cheque-type-it').click();
  });

  await step('Type a bank code that is not on the list, then the bank name', async () => {
    const line = drawer.getByTestId('cheque-line-0');
    await line.getByLabel(/^Bank$/).fill('93');
    await line.getByLabel('Bank name').fill('Bank of Palestine');
    await line.getByLabel(/Cheque no\./).fill('4812');
    await line.getByLabel(/^Branch/).fill('600');
    await line.getByLabel(/^Account/).fill('123456');
    await line.getByLabel(/^Due date/).fill(daysAfter(TODAY, 14));
    await line.getByLabel(/^Amount/).fill('1200');
  });

  await step('Save income and confirm', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
  });

  expect(api.last('POST', /^\/v1\/income$/)?.body).toMatchObject({ method: 'CHEQUE', cheque: { bankCode: '93', bankName: 'Bank of Palestine' } });
});

test('a photo whose client has an open Owed offers to pay it, and Save sends the cheque as a bundle paying that Owed', { tag: '@portal.cheques.pays-owed' }, async ({ page, step }) => {
  const owed = receivable(1, { customerId: C1, gross: '4500.00', title: 'Logo design' });
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    receivables: [owed],
    cheques: { reads: [{ ...read(1), match: { customerId: C1, receivableId: owed.id } }] },
  });
  let drawer: Awaited<ReturnType<typeof openCheque>>;

  await step('Open Add income, choose Cheque and upload a photo', async () => {
    drawer = await openCheque(page, api);
    await drawer.getByTestId('cheque-input').setInputFiles([photos[0]!]);
    await expect(drawer.getByTestId('cheque-line-0')).toBeVisible();
  });

  await step('The Owed the reader suggested is shown under the cheque', async () => {
    await expect(drawer.getByTestId('cheque-pays')).toContainText('Logo design');
  });

  await step('Save income and confirm', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
  });

  expect(api.last('POST', /^\/v1\/cheque-bundles$/)?.body).toMatchObject({ customerId: C1, receivableIds: [owed.id] });
});

test('an emailed cheque shows its picture beside its fields in the review', { tag: '@portal.cheques.review-photo' }, async ({ page, step }) => {
  const file = attachment(1, { filename: 'cheque-1.jpg', kind: 'OTHER', mimeType: 'image/jpeg' });
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    attachments: [file],
    cheques: { intakes: [{ id: 'd0000000-0000-4000-8000-000000000001', classifiedAs: 'CHEQUE_RECEIVED', fields: read(1).fields, confidence: read(1).confidence, customerId: C1, receivedOn: TODAY, imageFileId: file.id }] },
  });

  await step('Open Cheques and press Confirm on the emailed cheque', async () => {
    await api.open(page, `/p/${OFFICE_A}/cheques`);
    await page.getByTestId('cheque-confirm-d0000000-0000-4000-8000-000000000001').click();
  });

  await step('The cheque’s picture is beside its fields', async () => {
    const drawer = page.getByRole('dialog', { name: 'Confirm the cheque' });
    await expect(drawer.getByRole('img', { name: 'The cheque' })).toBeVisible();
    await expect(drawer.getByTestId('cheque-line-0')).toHaveAttribute('data-photo', '');
  });
});

test('three cheques saved as a bundle offer one receipt for all of them, issued against the bundle', { tag: '@portal.cheques.bundle-receipt' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'ready', cheques: { reads: [read(1), read(2), read(3)] } });
  let drawer: Awaited<ReturnType<typeof openCheque>>;

  await step('Open Add income, pick the client, choose Cheque and upload three photos', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    drawer = page.getByRole('dialog', { name: 'New income' });
    await drawer.getByLabel('Client (optional)').fill('Client 1');
    await drawer.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await drawer.getByRole('button', { name: /More details/ }).click();
    await drawer.getByRole('radio', { name: 'Cheque' }).click();
    await drawer.getByTestId('cheque-input').setInputFiles(photos);
    await expect(drawer.getByTestId('cheque-line-2')).toBeVisible();
  });

  await step('Save income and confirm', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('Issue one receipt · 3 cheques from the toast', async () => {
    await page.getByTestId('toast-live').getByRole('button', { name: 'Issue one receipt · 3 cheques' }).click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
  });

  const body = api.last('POST', /^\/v1\/issued-documents$/)?.body as { docType: string; fromEntry: { kind: string; bundleId: string }; payment?: unknown };
  expect(body).toMatchObject({ docType: 'RECEIPT', fromEntry: { kind: 'bundle' } });
  expect(body.payment).toBeUndefined();
  expect(api.calls('POST', /^\/v1\/cheque-bundles$/)).toHaveLength(1);
});

test('an Owed raised for a bounced cheque carries the tag Cheque bounced with its date', { tag: '@portal.cheques.owed-bounced' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    receivables: [receivable(1, { customerId: C1, gross: '4500.00', postingDate: TODAY, bouncedChequeId: 'c0000000-0000-4000-8000-000000000001' }), receivable(2, { customerId: C1, gross: '300.00' })],
    cheques: {},
  });

  await step('Open Owed', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
  });

  await step('Only the Owed raised for the bounced cheque is tagged', async () => {
    await expect(page.getByTestId('owed-bounced')).toHaveCount(1);
    await expect(page.getByTestId('owed-bounced')).toContainText('Cheque bounced');
  });
});

test('Owed › Record payment with two cheques offers one receipt for both, issued against the bundle', { tag: '@portal.cheques.owed-bundle-receipt' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    clientPreference: 'TAX_INVOICE_FIRST',
    invoicing: 'ready',
    receivables: [receivable(1, { customerId: C1, gross: '9000.00' })],
    cheques: { reads: [read(1), read(2)] },
  });
  let pay: import('@playwright/test').Locator;

  await step('Open Owed, press Record payment, choose Cheque and upload two photos', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('income-row').filter({ hasText: 'Client 1' }).locator('button.hp-idoc-row').click();
    await page.getByTestId('record-payment-open').click();
    pay = page.getByRole('dialog', { name: /Record payment/ });
    await pay.getByRole('radio', { name: 'Cheque' }).click();
    await pay.getByTestId('cheque-input').setInputFiles(photos.slice(0, 2));
    await expect(pay.getByTestId('cheque-line-1')).toBeVisible();
  });

  await step('Press Record payment', async () => {
    await pay.getByRole('button', { name: 'Record payment' }).click();
    await expect(pay).toHaveCount(0);
  });

  await step('Issue one receipt · 2 cheques from the toast', async () => {
    await page.getByTestId('toast-live').getByRole('button', { name: 'Issue one receipt · 2 cheques' }).click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
  });

  expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ docType: 'RECEIPT', fromEntry: { kind: 'bundle' } });
});

test('the client statement’s bounce line names the cheque and its bank', { tag: '@portal.cheques.statement-bounce-line' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', status: 'DUE', matters: [] })],
    receivables: [receivable(1, { customerId: C1, gross: '4500.00', postingDate: TODAY })],
    payments: [payment(1, { customerId: C1, amount: '4500.00', receivedOn: TODAY, status: 'REVERSED', bouncedCheque: { number: '004811', bankCode: '10' } })],
    cheques: {},
  });

  await step('Open a client whose cheque bounced', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    await expect(page.getByTestId('ledger-card')).toBeVisible();
  });

  await step('The statement shows the bounce line with the cheque number and bank', async () => {
    await expect(page.getByTestId('ledger-line').filter({ hasText: 'Cheque bounced' })).toContainText(/004811.* · Bank Leumi/);
  });
});

// ---- MUT-1424 (epic MUT-1402): cheques I pay with ----

const FIRM = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' as const };
const BILL = stubBill(1, TODAY);
const supplies = category(1, 'Office supplies');
const issuedRead = (n: number, over: Partial<StubChequeRead['fields']> = {}, branchConfidence = 0.98): StubChequeRead => ({
  fields: { number: `00481${n}`, bankCode: '10', branch: '912', account: '165521', amount: '1170.00', currency: 'ILS', date: daysAfter(TODAY, 30 * n), payeeName: 'Al-Quds Office Supplies', drawerName: null, ...over },
  confidence: { number: 0.99, bankCode: 0.98, branch: branchConfidence, account: 0.96, amount: 0.95, date: 0.93, payeeName: 0.95 },
  direction: 'ISSUED',
});
const issuedRow = (over: Partial<StubCheque> & Pick<StubCheque, 'id' | 'number' | 'maturityOn'>): StubCheque => ({
  direction: 'ISSUED', state: 'ISSUED', paymentId: null, bankCode: '10', branch: '912', account: '165521', amount: '500.00', currency: 'ILS', drawerName: null, payeeName: 'Al-Quds Office Supplies', version: 1, clientName: 'Al-Quds Office Supplies', ...over,
});
const dialogOf = (page: import('@playwright/test').Page, name: string | RegExp) => page.getByRole('dialog', { name });

async function openPay(page: import('@playwright/test').Page, api: FakeApi) {
  await api.open(page, `/p/${OFFICE_A}/expenses/bills?bill=${BILL.id}`);
  await dialogOf(page, 'Al-Quds Office Supplies').getByRole('button', { name: 'Record payment' }).click();
  const pane = dialogOf(page, 'Record payment · Al-Quds Office Supplies');
  await pane.getByRole('radio', { name: 'Cheque' }).click();
  return pane;
}

test('a bill paid by cheque: the photo is read in place, the one Check this is fixed, and the cheque is saved with the payment', { tag: '@portal.cheques.pay-bill-by-cheque' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM], bills: [BILL], cheques: { reads: [issuedRead(1, {}, 0.7)] } });
  let pane: Awaited<ReturnType<typeof openPay>>;

  await step('Open the bill, Record payment, choose Cheque', async () => {
    pane = await openPay(page, api);
    await expect(pane.getByTestId('cheque-drop')).toBeVisible();
    await expect(pane.getByTestId('cheque-type-it')).toBeVisible();
  });

  await step('Upload the cheque photo', async () => {
    await pane.getByTestId('cheque-input').setInputFiles(photos[0]!);
    await expect(pane.getByTestId('cheque-line-0')).toBeVisible();
    await expect(pane.getByText('Check this')).toHaveCount(1);
  });

  await step('Fix the field marked Check this', async () => {
    await pane.getByTestId('cheque-line-0').getByLabel(/^Branch/).fill('600');
    await expect(pane.getByText('Check this')).toHaveCount(0);
  });

  await step('Press Record payment', async () => {
    await pane.getByRole('button', { name: 'Record payment' }).click();
    await expect.poll(() => api.last('POST', '/v1/bill-payments')).toBeTruthy();
    const post = api.last('POST', '/v1/bill-payments');
    expect(post?.body).toMatchObject({ method: 'CHEQUE', amount: '1170.00', cheques: [{ number: '004811', branch: '600', payeeName: 'Al-Quds Office Supplies', amount: '1170.00' }] });
  });

  await step('Open the bill', async () => {
    const drawer = dialogOf(page, 'Al-Quds Office Supplies');
    await expect(drawer.locator('.hp-bill-pill-in').getByText('Paid', { exact: true })).toBeVisible();
    await expect(drawer.getByTestId('bill-payment-cheque')).toContainText('Cheque 004811');
    await expect(drawer.getByTestId('bill-payment-cheque')).toContainText('To clear');
  });
});

test('three cheques for one bill: + Next cheque carries the account, the number one up, a month on, and what is left; one request saves all', { tag: '@portal.cheques.pay-bill-three-cheques' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM], bills: [BILL], cheques: {} });
  let pane: Awaited<ReturnType<typeof openPay>>;

  await step('Open Record payment, choose Cheque and Type it', async () => {
    pane = await openPay(page, api);
    await pane.getByTestId('cheque-type-it').click();
  });

  await step('Type the first cheque for ₪400', async () => {
    const line = pane.getByTestId('cheque-line-0');
    await line.getByLabel(/Cheque no\./).fill('4812');
    await line.getByLabel(/^Bank/).fill('10');
    await line.getByLabel(/^Branch/).fill('912');
    await line.getByLabel(/^Account/).fill('165521');
    await line.getByLabel(/^Due date/).fill(daysAfter(TODAY, 30));
    await line.getByLabel(/^Amount/).fill('400');
  });

  await step('Press + Next cheque twice', async () => {
    await pane.getByTestId('cheque-next').click();
    await expect(pane.getByTestId('cheque-line-1').getByLabel(/Cheque no\./)).toHaveValue('4813');
    await expect(pane.getByTestId('cheque-line-1').getByLabel(/^Amount/)).toHaveValue('770.00');
    await pane.getByTestId('cheque-line-1').getByLabel(/^Amount/).fill('385');
    await pane.getByTestId('cheque-next').click();
    await expect(pane.getByTestId('cheque-line-2').getByLabel(/^Amount/)).toHaveValue('385.00');
    await expect(pane.getByLabel(/^Amount \*/)).toBeDisabled();
    await expect(pane.getByLabel(/^Amount \*/)).toHaveValue('1170.00');
  });

  await step('Press Record payment', async () => {
    await pane.getByRole('button', { name: 'Record payment' }).click();
    expect(api.calls('POST', '/v1/bill-payments')).toHaveLength(1);
    const body = api.last('POST', '/v1/bill-payments')?.body as { cheques: Array<{ amount: string }> };
    expect(body.cheques.map((c) => c.amount)).toEqual(['400.00', '385.00', '385.00']);
    const drawer = dialogOf(page, 'Al-Quds Office Supplies');
    await expect(drawer.locator('.hp-bill-pill-in').getByText('Paid', { exact: true })).toBeVisible();
    await expect(drawer.locator('.hp-bill-payment')).toHaveCount(3);
  });
});

test('an expense paid by cheque: Type it under the answer, saved with its cheque, listed under To clear', { tag: '@portal.cheques.expense-by-cheque' }, async ({ page, step }) => {
  const toReview = libraryReceipt(1, { filename: 'paper.jpg', mimeType: 'image/jpeg' });
  const api = new FakeApi({ profiles: [FIRM], categories: [supplies], cheques: {}, receipts: [toReview] });

  await step('Open Log expense, type an amount and a category', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?newExpense=true`);
    const drawer = dialogOf(page, 'Record expense');
    await drawer.getByPlaceholder('0.00').fill('480');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByLabel(/^Supplier(?!['’])/).fill('Al-Quds Office Supplies');
  });

  await step('Choose Cheque and Type it; another answer folds the block away and Cheque brings the draft back', async () => {
    const drawer = dialogOf(page, 'Record expense');
    const answers = drawer.getByRole('group', { name: 'How was it paid?' });
    await answers.getByRole('button', { name: 'Cheque' }).click();
    await drawer.getByTestId('cheque-type-it').click();
    const line = drawer.getByTestId('cheque-line-0');
    await line.getByLabel(/Cheque no\./).fill('4820');
    await line.getByLabel(/^Bank/).fill('10');
    await line.getByLabel(/^Branch/).fill('912');
    await line.getByLabel(/^Account/).fill('165521');
    await line.getByLabel(/^Due date/).fill(daysAfter(TODAY, 20));
    await answers.getByRole('button', { name: 'Cash' }).click();
    await expect(drawer.getByTestId('expense-cheque-block')).toHaveCount(0);
    await answers.getByRole('button', { name: 'Cheque' }).click();
    await expect(drawer.getByTestId('cheque-line-0').getByLabel(/Cheque no\./)).toHaveValue('4820');
  });

  await step('Save', async () => {
    await dialogOf(page, 'Record expense').getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('POST', '/v1/expenses').length, { timeout: 15_000 }).toBe(1);
    expect(api.last('POST', '/v1/expenses')?.body).toMatchObject({ paidWith: 'CHEQUE', amount: '480', cheque: { number: '4820', payeeName: 'Al-Quds Office Supplies' } });
  });

  await step('Open the old Expenses › To clear address: Cheques to suppliers lists it', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses?view=clear`);
    await expect(page.getByRole('table', { name: 'Cheques' })).toContainText('Al-Quds Office Supplies');
  });

  await step('Open a receipt waiting To review, choose Cheque and Type it, then Approve and file', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses/receipts/${toReview.id}`);
    await page.getByLabel('Amount').fill('90');
    await pickCategory(page.getByLabel('Category'), supplies.name);
    await page.getByRole('group', { name: 'How was it paid?' }).getByRole('button', { name: 'Cheque' }).click();
    await page.getByTestId('cheque-type-it').click();
    const line = page.getByTestId('cheque-line-0');
    await line.getByLabel(/Cheque no\./).fill('4821');
    await line.getByLabel(/^Bank/).fill('10');
    await line.getByLabel(/^Branch/).fill('912');
    await line.getByLabel(/^Account/).fill('165521');
    await line.getByLabel(/^Due date/).fill(daysAfter(TODAY, 25));
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect.poll(() => api.calls('POST', /\/approve$/).length, { timeout: 15_000 }).toBe(1);
    expect(api.last('POST', /\/approve$/)?.body).toMatchObject({ paidWith: 'CHEQUE', cheque: { number: '4821' } });
  });

  await step('The receipt’s cheque is listed too', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses?view=clear`);
    await expect(page.getByRole('table', { name: 'Cheques' })).toContainText('4821');
  });
});

test('Expenses › To clear: by due date, past due first; Cleared? takes the cheque off; the chip hides at 0', { tag: '@portal.cheques.out-to-clear' }, async ({ page, step }) => {
  const ids = [1, 2, 3].map((n) => `c0000000-0000-4000-8000-00000000000${n}`);
  const api = new FakeApi({
    profiles: [FIRM],
    cheques: {
      rows: [
        issuedRow({ id: ids[0]!, number: '004811', maturityOn: daysAfter(TODAY, -2) }),
        issuedRow({ id: ids[1]!, number: '004812', maturityOn: daysAfter(TODAY, 15) }),
        issuedRow({ id: ids[2]!, number: '004813', maturityOn: daysAfter(TODAY, 45) }),
      ],
    },
  });

  await step('Open Cheques › To suppliers: by due date, past due first', async () => {
    await api.open(page, `/p/${OFFICE_A}/cheques?list=to`);
    const rows = page.getByRole('table', { name: 'Cheques' }).locator('tbody').getByRole('row');
    await expect(rows).toContainText(['004811', '004812', '004813']);
    await expect(chequeRow(page, '004811')).toContainText('Past due');
    await expect(page.getByTestId('cheque-totals')).toBeVisible();
  });

  await step('Mark all three cleared, the past due one first', async () => {
    await chequeRow(page, '004811').click();
    await page.getByTestId('cheque-record-clearAsk').click();
    await expect(page.getByTestId('toast-live')).toContainText('Cheque cleared');
    expect(api.last('POST', new RegExp(`/v1/cheques/${ids[0]}/clear$`))?.headers['if-match']).toBe('1');
    await closeRecord(page);
    for (const number of ['004812', '004813']) {
      await chequeRow(page, number).click();
      await page.getByTestId('cheque-record-clear').click();
      await expect(page.getByTestId('cheque-record')).toContainText('Cleared');
      await closeRecord(page);
    }
    await expect(page.getByRole('table', { name: 'Cheques' }).getByText('Cleared', { exact: true })).toHaveCount(3);
    expect(api.calls('POST', /\/clear$/)).toHaveLength(3);
  });
});

test('Returned reopens the bill and marks its payment; Undo puts it back as Paid', { tag: '@portal.cheques.issued-returned' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM], bills: [BILL], cheques: { reads: [issuedRead(1)] } });

  await step('Pay the bill by cheque', async () => {
    const pane = await openPay(page, api);
    await pane.getByTestId('cheque-input').setInputFiles(photos[0]!);
    await expect(pane.getByTestId('cheque-line-0')).toBeVisible();
    await pane.getByRole('button', { name: 'Record payment' }).click();
    await expect(dialogOf(page, 'Al-Quds Office Supplies').locator('.hp-bill-pill-in').getByText('Paid', { exact: true })).toBeVisible();
  });

  await step('Open the cheque on Cheques › To suppliers, press Returned, then Undo in the notice', async () => {
    await page.goto(`/p/${OFFICE_A}/cheques?list=to`);
    await page.getByRole('table', { name: 'Cheques' }).locator('tbody').getByRole('row').click();
    await page.getByTestId('cheque-record-return').click();
    await expect(page.getByTestId('toast-live')).toContainText('Cheque returned · Bill to pay again');
    await page.getByTestId('toast-live').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.calls('POST', /\/undo-return$/).length).toBe(1);
  });

  await step('Press Returned again and open the bill: it owes the money again and the payment says Cheque returned', async () => {
    await page.goto(`/p/${OFFICE_A}/cheques?list=to`);
    await page.getByRole('table', { name: 'Cheques' }).locator('tbody').getByRole('row').click();
    await page.getByTestId('cheque-record-return').click();
    await expect(page.getByTestId('toast-live')).toContainText('Cheque returned · Bill to pay again');
    await page.goto(`/p/${OFFICE_A}/expenses/bills?bill=${BILL.id}`);
    const drawer = dialogOf(page, 'Al-Quds Office Supplies');
    await expect(drawer.getByRole('button', { name: 'Record payment' })).toBeVisible();
    await expect(drawer.getByTestId('bill-payment-cheque')).toContainText('Cheque returned');
  });
});

test('a receipt dropped in the cheque zone is offered as the receipt and never filed as a cheque', { tag: '@portal.cheques.not-a-cheque' }, async ({ page, step }) => {
  const noLine: StubChequeRead = { ...issuedRead(1), notCheque: true, fields: { ...issuedRead(1).fields, number: null, bankCode: null, branch: null, account: null } };
  const api = new FakeApi({ profiles: [FIRM], bills: [BILL], cheques: { reads: [noLine] } });
  let pane: Awaited<ReturnType<typeof openPay>>;

  await step('Open Record payment, choose Cheque and drop a photo with no cheque line', async () => {
    pane = await openPay(page, api);
    await pane.getByTestId('cheque-input').setInputFiles(photos[0]!);
    await expect(pane.getByTestId('cheque-not-a-cheque')).toContainText('This looks like a receipt');
    await expect(pane.getByTestId('cheque-line-0')).toHaveCount(0);
  });

  await step('Press Use it as the receipt', async () => {
    await pane.getByRole('button', { name: 'Use it as the receipt' }).click();
    await expect(pane.getByText('cheque-1.jpg')).toBeVisible();
  });
});

// ---- MUT-1827 (epic MUT-1402): what MUT-1424 left unbuilt ----

test('the own-cheque card: Record as a payment asks What does it pay?, a bill opens its Record payment on Cheque, already read', { tag: '@portal.cheques.own-cheque-record-as-payment' }, async ({ page, step }) => {
  const own = { ...issuedRead(1, { drawerName: 'Nour Studio' }), direction: 'ISSUED' as const };
  const api = new FakeApi({ profiles: [FIRM], bills: [BILL], cheques: { reads: [own] } });
  let drawer: Awaited<ReturnType<typeof openCheque>>;

  await step('Open Add income, choose Cheque and upload the business\'s own cheque', async () => {
    drawer = await openCheque(page, api);
    await drawer.getByTestId('cheque-input').setInputFiles(photos[0]!);
    await expect(drawer.getByTestId('cheque-own')).toContainText('Your own cheque');
  });

  await step('Press Record as a payment', async () => {
    await drawer.getByRole('button', { name: 'Record as a payment' }).click();
    const sheet = dialogOf(page, 'What does it pay?');
    await expect(sheet.getByTestId(`what-pays-bill-${BILL.id}`)).toContainText('Al-Quds Office Supplies');
    await expect(sheet.getByTestId('what-pays-expense')).toBeVisible();
  });

  await step('Choose the bill: Record payment opens on Cheque with the cheque read', async () => {
    await page.getByTestId(`what-pays-bill-${BILL.id}`).click();
    const pane = dialogOf(page, 'Record payment · Al-Quds Office Supplies');
    await expect(pane.getByRole('radio', { name: 'Cheque' })).toBeChecked();
    await expect(pane.getByTestId('cheque-line-0')).toContainText('004811');
  });

  await step('Press Record payment', async () => {
    await dialogOf(page, 'Record payment · Al-Quds Office Supplies').getByRole('button', { name: 'Record payment' }).click();
    expect(api.last('POST', '/v1/bill-payments')?.body).toMatchObject({ method: 'CHEQUE', cheques: [{ number: '004811', payeeName: 'Al-Quds Office Supplies' }] });
  });
});

test('a cheque drawn on a bank account the profile does not hold adds it when the payment is recorded, and the payment names it', { tag: '@portal.cheques.new-account' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM], bills: [BILL], cheques: { reads: [issuedRead(1)] } });
  let pane: Awaited<ReturnType<typeof openPay>>;

  await step('Open Record payment, choose Cheque and upload the photo: the From line says New account', async () => {
    pane = await openPay(page, api);
    await pane.getByTestId('cheque-input').setInputFiles(photos[0]!);
    await expect(pane.getByTestId('cheque-from')).toContainText('New account');
  });

  await step('Press Record payment', async () => {
    await pane.getByRole('button', { name: 'Record payment' }).click();
    await expect.poll(() => api.calls('POST', '/v1/bill-payments').length).toBe(1);
  });

  const account = api.last('POST', '/v1/payment-accounts');
  expect(account?.body).toEqual({ kind: 'BANK', tail: '5521', bankCode: '10' });
  expect(api.last('POST', '/v1/bill-payments')?.body).toMatchObject({ method: 'CHEQUE', paymentAccountId: expect.any(String) });
});

test('the bill\'s payment row shows the cheque photo as a thumbnail', { tag: '@portal.cheques.payment-photo' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM], bills: [BILL], cheques: { reads: [issuedRead(1)] } });

  await step('Pay the bill by cheque with a photo', async () => {
    const pane = await openPay(page, api);
    await pane.getByTestId('cheque-input').setInputFiles(photos[0]!);
    await expect(pane.getByTestId('cheque-line-0')).toBeVisible();
    await pane.getByRole('button', { name: 'Record payment' }).click();
  });

  await step('Open the bill: the payment row shows the photo', async () => {
    const drawer = dialogOf(page, 'Al-Quds Office Supplies');
    await expect(drawer.getByTestId('bill-payment-cheque')).toContainText('Cheque 004811');
    await expect(drawer.getByTestId('cheque-thumb')).toBeVisible();
  });
});

test('Add cheque details on an older expense paid by cheque saves the cheque against the expense', { tag: '@portal.cheques.details-on-expense' }, async ({ page, step }) => {
  const older = { ...expense(1, { amount: '480.00', vendor: 'Al-Quds Office Supplies', title: 'Paper', categoryId: supplies.id, occurredOn: daysAfter(TODAY, -3) }), paidWith: 'CHEQUE' } as never;
  const api = new FakeApi({ profiles: [FIRM], categories: [supplies], expenses: [older], cheques: {} });
  const id = (older as { id: string }).id;

  await step('Open the expense: it was paid by cheque and has none', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?expense=${id}`);
    await expect(page.getByTestId('cheque-add-details')).toBeVisible();
  });

  await step('Press Add cheque details, type the cheque and save it', async () => {
    await page.getByTestId('cheque-add-details').click();
    await page.getByTestId('cheque-type-it').click();
    const line = page.getByTestId('bill-payment-cheque-add').getByTestId('cheque-line-0');
    await line.getByLabel(/Cheque no\./).fill('4820');
    await line.getByLabel(/^Bank/).fill('12');
    await line.getByLabel(/^Branch/).fill('600');
    await line.getByLabel(/^Account/).fill('123456');
    await line.getByLabel(/^Due date/).fill(daysAfter(TODAY, 14));
    await line.getByLabel(/^Amount/).fill('480');
    await page.getByTestId('bill-payment-cheque-add').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('cheque-add-details')).toHaveCount(0);
  });

  const post = api.last('POST', '/v1/cheques');
  expect(post?.body).toMatchObject({ expenseId: id, number: '4820', bankCode: '12' });
  expect(post?.headers['if-match']).toBe('1');
});

/**
 * MUT-1647 approach (b) on a cheque (option C's place): the reader left the cheque number empty and AI reading is off,
 * so nothing went to the AI; the line offers the read. Read: reading on from the review, then the same photo is read
 * again and the empty number fills.
 */
test('AI reading off, a cheque photo read without its number: the review line asks, and Read fills the number from the same photo', { tag: '@portal.cheques.ai-ask-review' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    receiptAi: { ask: 'review', agreed: true, cap: { used: 0, limit: 3, resetsOn: '2026-12-20', window: 'week' } },
    cheques: { reads: [read(1, { number: null }), read(1)] },
  });
  const ask = page.getByTestId('receipt-ai-review-line');
  let drawer: Awaited<ReturnType<typeof openCheque>>;

  await step('Open Add income, choose Cheque and upload a photo the reader cannot read the number from', async () => {
    drawer = await openCheque(page, api);
    await drawer.getByTestId('cheque-input').setInputFiles(photos[0]!);
    await expect(drawer.getByTestId('cheque-line-0')).toBeVisible();
    await expect(drawer.getByTestId('cheque-line-0').getByLabel(/Cheque no\./)).toHaveValue('');
  });

  await step('The line «Fill the gaps with AI» shows under the cheque, with Read and Not now; nothing was read by AI', async () => {
    await expect(ask).toContainText('Fill the gaps with AI');
    await expect(ask.getByRole('button', { name: 'Not now' })).toBeVisible();
    expect(api.calls('PUT', /^\/v1\/me\/receipt-ai$/)).toHaveLength(0);
    expect(api.calls('POST', /^\/v1\/cheques\/read$/)).toHaveLength(1);
  });

  await step('Press Read: reading turns on from the review, and the same photo is read again', async () => {
    await ask.getByRole('button', { name: 'Read' }).click();
    await expect(ask).toHaveCount(0);
    expect(api.last('PUT', /^\/v1\/me\/receipt-ai$/)?.body).toEqual({ on: true, at: 'prompt', approach: 'review' });
    await expect.poll(() => api.calls('POST', /^\/v1\/cheques\/read$/).length).toBe(2);
  });

  await step('The cheque number fills', async () => {
    await expect(drawer.getByTestId('cheque-line-0').getByLabel(/Cheque no\./)).toHaveValue('004811');
  });
});
