import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/** MUT-2551: the Suppliers list of the new navigation (portal_nav), Add supplier and the supplier's page. */

const VENDOR = 'ddd10000-0000-4000-8000-000000000001';
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test('suppliers are listed with what is to pay, and one is added and opened', { tag: '@portal.suppliers.list' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, extraFeatures: ['portal_nav'] });
  const vendor = { id: VENDOR, name: 'Paz', registrationNo: null, phone: null, email: null, lastCategoryId: null, version: 1 };

  await step('Open Suppliers', async () => {
    await api.open(page, `/p/${OFFICE_A}/suppliers`, 'en', {
      beforeGoto: async () => {
        await page.route('**/v1/suppliers/overview*', (route) =>
          route.fulfill(json({ items: [{ vendorId: VENDOR, name: 'Gulf Feed', categoryId: null, expenseCount: 6, spentThisYear: [{ currency: 'ILS', amount: '6240.00' }], toPay: [{ currency: 'ILS', amount: '4100.00' }] }], nextCursor: null, total: 1 })),
        );
        await page.route('**/v1/vendors', (route) => (route.request().method() === 'POST' ? route.fulfill(json(vendor, 201)) : route.fallback()));
        await page.route(`**/v1/vendors/${VENDOR}`, (route) => route.fulfill(json(vendor)));
      },
    });
    await expect(page.getByRole('table', { name: 'Suppliers' })).toContainText('4,100');
  });

  await step('Choose Add supplier, type the name and Save', async () => {
    await page.getByTestId('supplier-add').click();
    await page.getByLabel('Supplier', { exact: true }).fill('Paz');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('vendor-page')).toContainText('Paz');
  });

  await step('Go back to Suppliers', async () => {
    await page.getByTestId('vendor-page').getByRole('link', { name: /Suppliers/ }).click();
    await expect(page.getByRole('table', { name: 'Suppliers' })).toBeVisible();
  });
});
