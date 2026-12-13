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
