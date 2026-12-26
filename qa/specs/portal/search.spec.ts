import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { CAFE, ClientBooksApi } from '../../support/clientBooksApi';
import { OFFICE_A, OFFICE_B, customer, office } from '../../support/portal';
import { FakeApi, currencyBlock, uid } from '../../support/portalApi';
import { SearchStub, searchItem } from '../../support/searchStub';

/** MUT-2546 (ADR-765, portal_nav on): the search at the top of every page, and the Customers list's filters. Written with the build, not run yet. */
type Page = import('@playwright/test').Page;
const C1 = customer(0).id;
const QUOTE = uid(0xd0, 700);
const BUDGET = `/p/${OFFICE_A}/budget`;
const world = () =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio'), office(OFFICE_B, 'Nour Accounting')],
    invoicing: 'ready',
    clients: 2,
    clientNames: ['Gulf Hotels', 'Cedar'],
    extraFeatures: ['portal_nav', 'quotes', 'budget'],
    summary: [currencyBlock('ILS', { outstanding: '9600.00', overdue: '0.00', customers: [{ customerId: C1, outstanding: '9600.00', overdue: '0.00', status: 'OUTSTANDING' }] })],
    issuedDocs: { [OFFICE_A]: [{ docType: 'QUOTE', number: 7, customerId: C1, customerName: 'Gulf Hotels', gross: '0.00', documentDate: '2026-12-01', lines: [{ description: 'Website', unitPrice: '4000.00' }] }] },
  });
const stubbed = async (api: FakeApi) => {
  const stub = new SearchStub();
  stub.rows = {
    customers: [
      searchItem(C1, OFFICE_A, 'Nour Studio', { name: 'Gulf Hotels', balances: [{ currency: 'ILS', amountMinor: '960000' }] }),
      searchItem(uid(0xc0, 9), OFFICE_B, 'Nour Accounting', { name: 'Gulf Feed' }),
    ],
    quotes: [searchItem(QUOTE, OFFICE_A, 'Nour Studio', { name: 'Gulf Hotels', detail: 'Website', number: 'QT-0007', round: 1, amountMinor: '400000', currency: 'ILS', on: '2026-12-01' })],
  };
  await stub.install(api);
  return stub;
};
const box = (page: Page) => page.getByRole('combobox', { name: 'Search everything' });
const search = (page: Page) => page.getByRole('dialog', { name: 'Search everything' });

test('a record is found from any page and closing it is that page', { tag: '@portal.search.find' }, async ({ page, step }) => {
  const api = world();
  const stub = await stubbed(api);
  await step('Open Budget and press /', async () => {
    await api.open(page, BUDGET);
    await expect(page.getByRole('button', { name: 'Search everything' })).toBeVisible();
    await page.keyboard.press('/');
    await expect(box(page)).toBeFocused();
  });
  await step("Type part of a customer's name", async () => {
    await box(page).fill('gulf');
    await expect(search(page).getByRole('group', { name: 'Customers' })).toContainText('Owes');
    await expect(search(page).getByRole('group', { name: 'Quotes' })).toContainText('Website');
    expect(page.url()).not.toMatch(/gulf/i);
    expect(stub.asked.at(-1)).toEqual({ q: 'gulf' });
    await attachScreenshot(page, 'portal-search-results');
  });
  await step('Choose the customer, then press Back', async () => {
    await page.getByTestId('search-customers').click();
    await expect(page).toHaveURL(new RegExp(`/clients/${C1}`));
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${BUDGET}$`));
  });
  await step('Search again, choose a quote, then press Escape', async () => {
    await page.keyboard.press('/');
    await box(page).fill('website');
    await page.getByTestId('search-quotes').click();
    await expect(page.getByTestId('issued-panel')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${BUDGET}\\?found=`));
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('issued-panel')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${BUDGET}$`));
  });
});

test('every business, each result with its own', { tag: '@portal.search.businesses' }, async ({ page, step }) => {
  const api = world();
  await stubbed(api);
  await step('Search a name in one business', async () => {
    await api.open(page, BUDGET);
    await page.getByRole('button', { name: 'Search everything' }).click();
    await box(page).fill('gulf');
    await expect(page.getByTestId('search-customers')).toHaveCount(1);
  });
  await step('Press All my businesses', async () => {
    await search(page).getByRole('button', { name: 'All my businesses' }).click();
    await expect(page.getByTestId('search-customers')).toHaveCount(2);
    await expect(page.getByTestId('search-customers').last()).toContainText('Nour Accounting');
    await attachScreenshot(page, 'portal-search-all-businesses');
  });
  await step('Choose the result of the other business', async () => {
    await page.getByTestId('search-customers').last().click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/clients/`));
  });
});

test('on a phone, in Arabic', { tag: '@portal.search.narrow' }, async ({ page, step }) => {
  const api = world();
  await stubbed(api);
  await step('Open the search at 375 px in Arabic', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, BUDGET, 'ar');
    await page.getByRole('button', { name: 'بحث في كل شيء' }).click();
    await expect(page.getByRole('combobox')).toBeFocused();
    await expectNoHorizontalOverflow(page, 'Search, Arabic, 375');
  });
  await step('Type a name that nobody has', async () => {
    await page.getByRole('combobox').fill('زيتون');
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('لا يوجد شيء هنا.');
    await attachScreenshot(page, 'portal-search-nothing-ar');
  });
  await step('Press Close', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'إغلاق' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${BUDGET}$`));
  });
});

test("an accountant's search", { tag: '@portal.search.accountant' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ features: ['portal_nav'], clients: [{ profileId: CAFE, name: 'Cafe', ownerName: 'Rana', status: 'active', entriesThisMonth: 4, lastActivityAt: new Date().toISOString(), ownerEmail: 'owner@client.example' }] });
  const stub = new SearchStub();
  stub.clients = [{ profileId: CAFE, name: 'Cafe', ownerName: 'Rana' }];
  stub.rows = { documents: [searchItem(uid(0xd0, 701), CAFE, 'Cafe', { name: 'Gulf Hotels', docType: 'TAX_INVOICE', number: 'INV-0058', amountMinor: '100000', currency: 'ILS', on: '2026-12-01' })] };
  await step('Open the desk and press Search clients and documents', async () => {
    await api.open(page, '/client-books');
    await stub.install({ stub: (path, answer) => page.route(path, answer) });
    await page.getByRole('button', { name: 'Search clients and documents' }).click();
  });
  await step("Type a client's name", async () => {
    await page.getByRole('dialog').getByRole('combobox').fill('cafe');
    await expect(page.getByRole('dialog').getByRole('group')).toHaveCount(2);
    await expect(page.getByTestId('search-documents')).toContainText('Cafe');
    await attachScreenshot(page, 'portal-search-accountant');
  });
  await step('Choose the client', async () => {
    await page.getByTestId('search-client').click();
    await expect(page).toHaveURL(new RegExp(`/client-books/${CAFE}`));
  });
});

test('Customers: who owes, who is late', { tag: '@portal.search.customers-filter' }, async ({ page, step }) => {
  const rows = page.getByRole('table').getByRole('link');
  await step('Open Customers from a link to Late with a search that matches nobody', async () => {
    await world().open(page, `/p/${OFFICE_A}/clients?state=late&q=zzz`);
    await expect(page.getByRole('tab', { name: /^Late/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByPlaceholder('Search clients')).toHaveValue('zzz');
    await expect(page.getByText('Nothing matches these filters.')).toBeVisible();
  });
  await step('Press Clear filters', async () => {
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(rows).toHaveCount(2);
  });
  await step('Choose Owe money', async () => {
    await page.getByRole('tab', { name: /^Owe money/ }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveText('Gulf Hotels');
    await expect(page).toHaveURL(/state=owe/);
  });
});
