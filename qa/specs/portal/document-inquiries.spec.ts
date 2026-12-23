import { test, expect } from '../../support/qa';
import { ClientBooksApi, LINA, RANA } from '../../support/clientBooksApi';
import { InquiriesStub } from '../../support/inquiriesStub';

/** MUT-1564, MUT-2439: questions on a record over the in-memory API. The signed-in person is the accountant, then the owner. */
const EXPENSE = 'e0000000-0000-4000-8000-000000000001';
const record = { id: EXPENSE, occurredOn: '2026-12-12', amount: '340.00', currency: 'ILS', title: 'Fuel', vendor: 'Delek', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: null, receipts: [], version: 1, approval: 'APPROVED', createdAt: '2026-12-12T09:00:00.000Z', updatedAt: '2026-12-12T09:00:00.000Z' };

const setup = () => {
  const inquiries = new InquiriesStub({ [RANA.profileId]: 'Rana' });
  const api = new ClientBooksApi({ clients: [RANA, LINA], conversations: inquiries, businessProfile: true, features: ['accountant_threads', 'document_inquiries'] });
  return { inquiries, api };
};
/** The one expense the question is about, on either side. */
const withExpense = (page: import('@playwright/test').Page) => page.route(`**/v1/expenses/${EXPENSE}`, (route) => route.fulfill({ json: record }));

test('The accountant asks about an expense from its pane', { tag: '@portal.document-inquiries.accountant-asks-from-expense' }, async ({ page, step }) => {
  const { inquiries, api } = setup();
  await step('Open the expense in the client’s book and press Ask the client', async () => {
    await api.open(page, `/client-books/${RANA.profileId}`);
    await withExpense(page);
    await page.goto(`/client-books/${RANA.profileId}?entry=${EXPENSE}`);
    await page.getByTestId('ask-client').click();
  });
  await step('Choose Receipt missing, add a line, press Send: the question is on the record', async () => {
    await page.getByRole('button', { name: 'Receipt missing' }).click();
    await page.getByLabel('Add a line').fill('The tax invoice please');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('inquiry-thread')).toContainText('Receipt missing');
    await expect(page.getByTestId('inquiry-thread')).toContainText('The tax invoice please');
    await expect(page.getByTestId('ask-client')).toHaveCount(0);
    expect(inquiries.questions).toHaveLength(1);
  });
});

test('The owner answers «I don’t have it» on the expense', { tag: '@portal.document-inquiries.client-quick-answer' }, async ({ page, step }) => {
  const { inquiries, api } = setup();
  const { OFFICE_A } = await import('../../support/portal');
  inquiries.ask(OFFICE_A, 'expense', EXPENSE, ['missing_receipt'], 'The tax invoice please');
  await step('Open the expense: the accountant’s question is at the top', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await withExpense(page);
    await page.goto(`/p/${OFFICE_A}/expenses?expense=${EXPENSE}`);
    await expect(page.getByTestId('record-question')).toContainText('Receipt missing');
  });
  await step('Press I don’t have it: the question folds to answered; Show brings it back', async () => {
    await page.getByRole('button', { name: "I don't have it" }).click();
    await expect(page.getByTestId('inquiry-folded')).toContainText('Question · answered');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page.getByTestId('inquiry-thread')).toContainText("I don't have it");
  });
});

test('The accountant reads the answer and closes the question', { tag: '@portal.document-inquiries.accountant-closes' }, async ({ page, step }) => {
  const { inquiries, api } = setup();
  const question = inquiries.ask(RANA.profileId, 'expense', EXPENSE, ['unclear_amount'], '');
  question.thread.messages.push({ id: 'answer', from: 'client', authorName: null, body: 'It was 340', createdAt: new Date().toISOString() });
  await step('Open the expense and read the answer', async () => {
    await api.open(page, `/client-books/${RANA.profileId}`);
    await withExpense(page);
    await page.goto(`/client-books/${RANA.profileId}?entry=${EXPENSE}`);
    await expect(page.getByTestId('inquiry-thread')).toContainText('It was 340');
  });
  await step('Press Close question: one line, and Ask the client is back', async () => {
    await page.getByRole('button', { name: 'Close question' }).click();
    await expect(page.getByTestId('inquiry-folded')).toContainText('Question · closed');
    await expect(page.getByTestId('ask-client')).toBeVisible();
  });
});

test('The mail’s address opens the record with the question on it', { tag: '@portal.document-inquiries.address-opens-record' }, async ({ page, step }) => {
  const { inquiries, api } = setup();
  const { OFFICE_A } = await import('../../support/portal');
  const question = inquiries.ask(OFFICE_A, 'expense', EXPENSE, ['missing_receipt'], 'The tax invoice please');
  await step('Open the address: the expense opens with the question at the top', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await withExpense(page);
    await page.goto(`/p/${OFFICE_A}?inquiry=${question.thread.id}`);
    await expect(page).toHaveURL(new RegExp(`expense=${EXPENSE}`));
    await expect(page.getByTestId('record-question')).toContainText('The tax invoice please');
  });
});
