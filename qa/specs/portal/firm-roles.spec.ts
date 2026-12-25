import { test, expect } from '../../support/qa';
import { OFFICE_A, office, openSignedInPortal, type StubProfile } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-305 (§10, DR2): a firm SUBMITTER's portal is their Expenses; an OWNER and a BOOKKEEPER keep everything. Every /v1
 * call is answered by the in-memory API; `role` on the stub profile narrows `access` and `income` as the server does.
 */

const firmAs = (role: 'SUBMITTER' | 'BOOKKEEPER'): StubProfile => ({ id: OFFICE_A, name: 'Sader & Partners', type: 'BUSINESS', owned: false, writerOfRecord: null, firm: true, role });
const EXPENSES = new RegExp(`/p/${OFFICE_A}/expenses$`);

test("A firm submitter's portal is their Expenses", { tag: '@portal.firm-roles.submitter-expenses-only' }, async ({ page, step }) => {
  await step('As a firm submitter, open the profile', async () => {
    await openSignedInPortal(page, { profiles: [firmAs('SUBMITTER')], path: `/p/${OFFICE_A}` });
    await expect(page).toHaveURL(EXPENSES);
  });
  await step('Open Owed and Clients by their addresses', async () => {
    for (const section of ['owed', 'clients']) {
      await page.goto(`/p/${OFFICE_A}/${section}`);
      await expect(page).toHaveURL(EXPENSES);
    }
  });
  await step('The sidebar holds Expenses and Waiting for you, and + makes an expense, never a document', async () => {
    await expect(page.getByRole('navigation', { name: 'Sections' }).locator('.hp-nav-name')).toHaveText(['Expenses', 'Waiting for you']);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'New' });
    await expect(menu.getByRole('menuitem', { name: 'Expense', exact: true })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Invoice or receipt' })).toHaveCount(0);
  });
});

test('A firm bookkeeper keeps the whole portal', { tag: '@portal.firm-roles.bookkeeper-keeps-everything' }, async ({ page, step }) => {
  await step('As a firm bookkeeper, open the profile', async () => {
    await openSignedInPortal(page, { profiles: [firmAs('BOOKKEEPER')], path: `/p/${OFFICE_A}` });
  });
  await step('Home opens, and the sidebar has Home, Income, Expenses and Customers, with the firm marked Member in the profile chip', async () => {
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
    const names = page.getByRole('navigation', { name: 'Sections' }).locator('.hp-nav-name');
    for (const name of ['Home', 'Waiting for you', 'Income', 'Expenses', 'Customers', 'Reports']) await expect(names.getByText(name, { exact: true })).toBeVisible();
    // MUT-1658: the sheet marks a firm you belong to Member; the firm link lives on the profile's settings page
    await page.getByRole('button', { name: /^Profile:/ }).click();
    await expect(page.getByRole('dialog').getByText('Member', { exact: true })).toBeVisible();
  });
});

/** MUT-1260: issuing follows the member's role, not ownership: a bookkeeper issues and cancels, a submitter does neither. */
const issuingAs = (role: 'BOOKKEEPER' | 'SUBMITTER') =>
  new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), owned: false, firm: true, role }], clients: 1, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'ready' });

test('A bookkeeper issues a transaction invoice and cancels it', { tag: '@portal.firm-roles.bookkeeper-issues-and-cancels' }, async ({ page, step }) => {
  const api = issuingAs('BOOKKEEPER');
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await step('As a bookkeeper, open Documents › Issued and choose Issue a document', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
  });
  await step('Issue a transaction invoice of 500 for Client 1', async () => {
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByRole('radio', { name: 'Transaction invoice' }).click();
    await drawer.getByLabel('Description').fill('Sent twice');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('500');
    await page.getByTestId('issue-submit').click();
    // the price list offers to keep a typed line before it shows the document
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Transaction invoice PR-0001');
  });
  await step('Cancel it with a reason', async () => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: /^Cancel transaction invoice/ }).click();
    await page.getByLabel('Reason (optional)').fill('sent twice');
    await page.getByTestId('payment-request-cancel-confirm').click();
    await expect(page.getByTestId('issued-status')).toHaveText('Cancelled');
    await expect(page.getByTestId('payment-request-cancelled')).toContainText('CX-0001');
  });
});

test('A submitter has no issuing actions', { tag: '@portal.firm-roles.submitter-no-issuing' }, async ({ page, step }) => {
  const api = issuingAs('SUBMITTER');
  await step('As a submitter, open Documents › Issued by its address', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await expect(page).toHaveURL(EXPENSES);
  });
  await step('Neither Issue a document nor Cancel is offered', async () => {
    await expect(page.getByTestId('issue-open')).toHaveCount(0);
    await expect(page.getByTestId('payment-request-cancel')).toHaveCount(0);
  });
});
