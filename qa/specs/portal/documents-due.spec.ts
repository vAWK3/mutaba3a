import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/** MUT-1868: a USD item in To issue is issuable like a shekel one while the foreign-currency feature is on. Written with the build, not run yet. */
const C1 = customer(0).id;
const ENTRY = 'e0000000-0000-4000-8000-000000000043';

test('a USD item in To issue opens the Issue drawer in its currency', { tag: '@portal.documents-due.foreign-currency-issuable' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Northwind Labs'],
    clientCountries: ['IL'],
    foreignCurrency: { rates: { USD: '3.6420' }, rateDate: '2026-12-11' },
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0043' }, customerId: C1, amount: '4250.00', currency: 'USD', date: '2026-12-11' }],
  });

  await step('Open Documents › To issue with a 4,250.00 USD owed of a client in Israel', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    const row = page.getByTestId(`due-row-${ENTRY}`);
    await expect(row).toContainText('$4,250.00');
    await expect(row.locator('.hp-due-why')).toHaveCount(0);
  });

  await step('Choose Issue on the row', async () => {
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(drawer.getByText('Total (USD)')).toBeVisible();
    await expect(drawer.getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('4250.00');
  });
});

/** MUT-1855 (MUT-1853, A): Issue all for a business client without its number asks for it in the confirm. */
test('Issue all for a business client without its number asks for it in the confirm', { tag: '@portal.documents-due.issue-all-missing-number' }, async ({ page, step }) => {
  const E1 = 'e0000000-0000-4000-8000-000000000051';
  const E2 = 'e0000000-0000-4000-8000-000000000052';
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    taxDetailsFeature: true,
    clients: 1,
    clientNames: ['Northwind Labs'],
    clientKinds: ['BUSINESS'],
    documentsDue: [
      { kind: 'TAX_INVOICE', entry: { kind: 'owed', id: E1, number: 'CHG-2026-0051' }, customerId: C1, amount: '1200.00', currency: 'ILS', date: '2026-12-11' },
      { kind: 'TAX_INVOICE', entry: { kind: 'owed', id: E2, number: 'CHG-2026-0052' }, customerId: C1, amount: '800.00', currency: 'ILS', date: '2026-12-12' },
    ],
  });
  const group = page.getByTestId(`due-group-${C1}`);

  await step('With tax details required on, open Documents › To issue for a business client with no number and two tax documents due', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    await expect(group).toContainText('Needs the number');
  });

  await step('Choose Issue all for the client', async () => {
    await group.getByRole('button', { name: 'Issue all' }).click();
    await expect(group.getByTestId('due-number')).toBeVisible();
  });

  await step('Choose Issue with the number field empty', async () => {
    await group.getByRole('button', { name: 'Issue 2' }).click();
    await expect(group.getByText('Enter the number.')).toBeVisible();
    await expect(group.getByTestId(`due-row-${E1}`)).toBeVisible();
  });

  await step('Type a valid number and choose Issue', async () => {
    await group.getByTestId('due-number').fill('514567890');
    await group.getByRole('button', { name: 'Issue 2' }).click();
    await expect(page.getByTestId(`due-row-${E1}`)).toHaveCount(0);
    await expect(page.getByTestId(`due-row-${E2}`)).toHaveCount(0);
  });
});

/** MUT-668: a payment recorded through the API is issuable (link only). The server half (origin kept, 409 HAS_DOCUMENT) is in routes-issuing-api-payment.test.ts. Written with the build, not run yet. */
test('A payment an app recorded through the API is listed as issuable and opens the Issue drawer', { tag: '@portal.documents-due.api-payment-issuable' }, async ({ page, step }) => {
  const ENTRY_API = 'e0000000-0000-4000-8000-000000000068';
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Northwind Labs'],
    documentsDue: [{ kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: ENTRY_API, number: 'PAY-2026-0068' }, customerId: C1, amount: '500.00', currency: 'ILS', date: '2026-12-11', linkOnly: true }],
  });

  await step('Open Documents › To issue with a 500.00 payment a connected app recorded for a client', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    const row = page.getByTestId(`due-row-${ENTRY_API}`);
    await expect(row).toContainText('₪500.00');
    await expect(row.locator('.hp-due-why')).toHaveCount(0);
  });

  await step('Choose Issue on the row', async () => {
    await page.getByTestId(`due-issue-${ENTRY_API}`).click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(drawer.getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('500.00');
  });
});
