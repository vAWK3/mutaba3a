import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, category, expense, todayInJerusalem } from '../../support/portalApi';
import { stubBill } from '../../support/billsApi';

/** MUT-2539: Expenses of the new navigation (portal_nav): bills and expenses in one list, with states, filters and totals. Written with the build, not run yet. */
const TODAY = todayInJerusalem();
const FIRM = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' as const };
const EXPENSES = `/p/${OFFICE_A}/expenses`;
const FUEL = category(1, 'Fuel');
const backing = { state: 'PAID', documents: [{ receiptId: 'c0000000-0000-4000-8000-000000000001', kind: 'TAX_INVOICE_RECEIPT' }], proof: true, vatDeductible: true, awaiting: null };
const seed = () =>
  new FakeApi({
    profiles: [FIRM],
    extraFeatures: ['business_terms', 'portal_nav'],
    categories: [FUEL],
    bills: [stubBill(1, TODAY, { vendor: 'Gulf Feed', dueIn: 5 })],
    expenses: [
      { ...expense(1, { amount: '200.00', vendor: 'Paz', title: 'Fuel', occurredOn: TODAY, categoryId: FUEL.id }), backing } as never,
      { ...expense(2, { amount: '50.00', vendor: 'Osem', title: 'Coffee', occurredOn: TODAY }), backing } as never,
    ],
  });
const suppliers = (page: import('@playwright/test').Page) => async () => {
  await page.route('**/v1/suppliers/overview*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], nextCursor: null, total: 0 }) }));
};

test('Expenses has its states, search and totals', { tag: '@portal.expenses-documents.expenses-page' }, async ({ page, step }) => {
  const api = seed();
  await step('Open Expenses with the new navigation on', async () => {
    await api.open(page, EXPENSES, 'ar', { beforeGoto: suppliers(page) });
    await expect(page.getByTestId('expense-document-row')).toHaveCount(3);
    await api.open(page, EXPENSES, 'en', { beforeGoto: suppliers(page) });
    await expect(page.getByTestId('expenses-totals')).toContainText('1,170.00');
    await expect(page.getByTestId('expenses-totals')).toContainText('250.00');
  });
  await step('Choose To pay, then Paid', async () => {
    await page.getByRole('tab', { name: 'To pay' }).click();
    await expect(page.getByTestId('expense-document-row')).toHaveCount(1);
    await page.getByRole('tab', { name: 'Paid' }).click();
    await expect(page.getByTestId('expense-document-row')).toHaveCount(2);
  });
  await step('Search for a supplier', async () => {
    await page.getByPlaceholder('Search expenses').fill('paz');
    await expect(page.getByTestId('expense-document-row')).toHaveCount(1);
    await expect(page).toHaveURL(/q=paz/);
  });
});

test('Links to Expenses open the right list or form', { tag: '@portal.expenses-documents.expenses-links' }, async ({ page, step }) => {
  const api = seed();
  await step('Open a budget line’s address', async () => {
    await api.open(page, `${EXPENSES}?view=receipts&categoryId=${FUEL.id}&currency=ILS&from=${TODAY.slice(0, 7)}-01&to=${TODAY}`, 'en', { beforeGoto: suppliers(page) });
    await expect(page.getByTestId('expense-document-row')).toHaveCount(1);
    await expect(page.getByTestId('expense-document-row')).toContainText('Paz');
  });
  await step('Open the allocation number check from its address', async () => {
    await api.open(page, `${EXPENSES}?allocationCheck=true`, 'en', { beforeGoto: suppliers(page) });
    await expect(page.getByRole('dialog', { name: /allocation number/i })).toBeVisible();
  });
});
