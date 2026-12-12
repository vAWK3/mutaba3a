import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, attachment, daysAfter, receivable, todayInJerusalem } from '../../support/portalApi';
import type { StubCheque, StubChequeRead } from '../../support/chequesStub';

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
    await page.getByTestId('save-moment-confirm').click();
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
    await expect(drawer.getByText('From the photo').first()).toBeVisible();
  });

  await step('Fix the one field marked Check this', async () => {
    await drawer.getByTestId('cheque-line-1').getByLabel(/^Branch/).fill('600');
    await expect(drawer.getByText('Check this')).toHaveCount(0);
  });

  await step('Save income and confirm', async () => {
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await page.getByTestId('save-moment-confirm').click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/3 cheques recorded/);
  });

  const post = api.last('POST', /^\/v1\/cheque-bundles$/);
  const body = post?.body as { customerId: string; cheques: Array<{ number: string; amount: string; branch: string }> };
  expect(body.customerId).toBe(C1);
  expect(body.cheques.map((c) => c.amount)).toEqual(['4500.00', '4500.00', '4500.00']);
  expect(body.cheques[1]?.branch).toBe('600');
});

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

  await step('Open Received and choose To clear', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.getByRole('tab', { name: /To clear/ }).click();
    await expect(page.getByTestId('to-clear')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Due · past due' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Later' })).toBeVisible();
    await expect(page.getByTestId('to-clear-sum')).toBeVisible();
  });

  await step('The deposited cheque past its due date asks Cleared?; the one due later offers only Bounced', async () => {
    await expect(page.getByTestId('cheque-clearAsk-c0000000-0000-4000-8000-000000000001')).toHaveText('Cleared?');
    await expect(page.getByTestId('cheque-clearAsk-c0000000-0000-4000-8000-000000000003')).toHaveCount(0);
    await expect(page.getByTestId('cheque-bounce-c0000000-0000-4000-8000-000000000003')).toBeVisible();
  });

  await step('Press Deposited on the cheque in hand', async () => {
    await page.getByTestId('cheque-deposit-c0000000-0000-4000-8000-000000000002').click();
    await expect(page.getByTestId('toast-live')).toContainText('deposited');
    const post = api.last('POST', /\/v1\/cheques\/c0000000-0000-4000-8000-000000000002\/deposit$/);
    expect(post?.headers['if-match']).toBe('1');
  });
});

test('Bounced says the amount is owed again, and Undo takes it back', { tag: '@portal.cheques.bounce-undo' }, async ({ page, step }) => {
  const id = 'c0000000-0000-4000-8000-000000000001';
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, cheques: { rows: [row({ id, number: '004811', maturityOn: daysAfter(TODAY, 5), state: 'DEPOSITED' })] } });

  await step('Open Received › To clear and press Bounced', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.getByRole('tab', { name: /To clear/ }).click();
    await page.getByTestId(`cheque-bounce-${id}`).click();
    await expect(page.getByTestId('toast-live')).toContainText('Cheque bounced');
    await expect(page.getByTestId('toast-live')).toContainText('owed again');
    expect(api.last('POST', new RegExp(`/v1/cheques/${id}/bounce$`))?.headers['if-match']).toBe('1');
  });

  await step('Press Undo', async () => {
    await page.getByTestId('toast-live').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId(`cheque-bounce-${id}`)).toBeVisible();
    expect(api.last('POST', new RegExp(`/v1/cheques/${id}/undo-bounce$`))?.headers['if-match']).toBe('2');
  });
});

test('an emailed cheque waits To confirm at the top; Confirm opens it prefilled and records it as Received', { tag: '@portal.cheques.email-to-confirm' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    cheques: { intakes: [{ id: 'd0000000-0000-4000-8000-000000000001', classifiedAs: 'CHEQUE_RECEIVED', fields: read(1).fields, confidence: read(1, {}, 0.7).confidence, customerId: C1, receivedOn: TODAY }] },
  });

  await step('Open Received › To clear', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.getByRole('tab', { name: /To clear/ }).click();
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
    await expect(page.getByRole('table', { name: 'Later' })).toBeVisible();
  });
});

// ---- MUT-1825: what MUT-1415 left unbuilt ----------------------------------------------------------------------------

test('Deposited and Cleared each have an Undo that sends undo-deposit and undo-clear', { tag: '@portal.cheques.undo-deposit-clear' }, async ({ page, step }) => {
  const id = 'c0000000-0000-4000-8000-000000000001';
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, cheques: { rows: [row({ id, number: '004811', maturityOn: daysAfter(TODAY, -2), state: 'IN_HAND' })] } });

  await step('Open Received › To clear and press Deposited, then Undo', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.getByRole('tab', { name: /To clear/ }).click();
    await page.getByTestId(`cheque-deposit-${id}`).click();
    await expect(page.getByTestId('toast-live')).toContainText('deposited');
    await page.getByTestId('toast-live').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId(`cheque-deposit-${id}`)).toBeVisible();
    expect(api.last('POST', new RegExp(`/v1/cheques/${id}/undo-deposit$`))?.headers['if-match']).toBe('2');
  });

  await step('Press Deposited again, then Cleared?, then Undo', async () => {
    await page.getByTestId(`cheque-deposit-${id}`).click();
    await expect(page.getByTestId(`cheque-clearAsk-${id}`)).toBeVisible();
    await page.getByTestId(`cheque-clearAsk-${id}`).click();
    await expect(page.getByTestId('toast-live')).toContainText('Cheque cleared');
    await page.getByTestId('toast-live').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId(`cheque-clearAsk-${id}`)).toBeVisible();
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
    await page.getByTestId('save-moment-confirm').click();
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
    await page.getByTestId('save-moment-confirm').click();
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

  await step('Open Received › To clear and press Confirm on the emailed cheque', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.getByRole('tab', { name: /To clear/ }).click();
    await page.getByTestId('cheque-confirm-d0000000-0000-4000-8000-000000000001').click();
  });

  await step('The cheque’s picture is beside its fields', async () => {
    const drawer = page.getByRole('dialog', { name: 'Confirm the cheque' });
    await expect(drawer.getByRole('img', { name: 'The cheque' })).toBeVisible();
    await expect(drawer.getByTestId('cheque-line-0')).toHaveAttribute('data-photo', '');
  });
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
