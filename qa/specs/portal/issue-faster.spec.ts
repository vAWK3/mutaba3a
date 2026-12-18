import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-2217: the price list in the issue form, its page, and the order number. Written with the build, not run yet
 * (sprint mode, no QA). The price-list routes are stubbed on the page; the fake API plays issuing.
 */
const item = (over: Record<string, unknown> = {}) => ({ id: 'a1111111-1111-4111-8111-111111111111', names: { en: 'Design day' }, kind: 'SERVICE', unitPrice: '800.00', currency: 'ILS', pricesIncludeVat: false, vatExempt: false, unit: null, archivedAt: null, useCount: 0, lastUsedAt: null, version: 1, ...over });

const world = () =>
  new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', clients: 1, clientNames: ['Al-Nour Development'], extraFeatures: ['saved_items', 'quotes'], documentFeatures: { actions: true } });

test('A typed line goes to the price list and the next document picks it', { tag: '@portal.issue-faster.saved-items' }, async ({ page, step }) => {
  const api = world();
  const items: Record<string, unknown>[] = [];
  await api.stub('**/v1/saved-items**', (route) => {
    if (route.request().method() === 'POST') {
      items.push(item());
      return route.fulfill({ status: 201, json: items[0] });
    }
    return route.fulfill({ json: { items } });
  });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open the issue form, type a line and press Add to price list', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed?view=documents`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Description').fill('Design day');
    await drawer.getByLabel('Price', { exact: true }).fill('800');
    await drawer.getByTestId('line-add-to-list').click();
    await expect(page.getByText('Added to price list')).toBeVisible();
  });

  await step('Start again, type the first letters and pick the suggestion', async () => {
    await drawer.getByLabel('Description').fill('');
    await drawer.getByLabel('Description').fill('Des');
    await drawer.getByTestId('line-picker-option').first().click();
    await expect(drawer.getByLabel('Description')).toHaveValue('Design day');
    await expect(drawer.getByLabel('Price', { exact: true })).toHaveValue('800.00');
  });
});

test('The price list page lists items and archives with Undo', { tag: '@portal.issue-faster.price-list-page' }, async ({ page, step }) => {
  const api = world();
  await api.stub('**/v1/saved-items/*/archive', (route) => route.fulfill({ json: item({ archivedAt: new Date().toISOString() }) }));
  await api.stub('**/v1/saved-items**', (route) => route.fulfill({ json: { items: [item()] } }));

  await step('Open the Price list page', async () => {
    await api.open(page, `/p/${OFFICE_A}/price-list`);
    await expect(page.getByTestId('price-list-item')).toContainText('Design day');
  });

  await step('Archive the item', async () => {
    await page.getByTestId('price-list-item').click();
    await page.getByTestId('price-item-archive').click();
    await expect(page.getByText('Design day archived')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  });
});

test('The order number on a quote reaches the issued document', { tag: '@portal.issue-faster.order-number' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Issue a quote with an order number', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed?view=documents`);
    await page.getByTestId('issue-open').click();
    await drawer.getByRole('radio', { name: 'Quote' }).click();
    await drawer.getByRole('combobox', { name: 'Client' }).fill('Al-Nour');
    await drawer.getByRole('option', { name: /Al-Nour/ }).first().click();
    await drawer.getByTestId('issue-order-ref-add').click();
    await drawer.getByLabel('Customer’s order no.').fill('4500-1182');
    await drawer.getByLabel('Description').fill('Brand identity');
    await drawer.getByLabel('Price', { exact: true }).fill('4000');
    await drawer.getByTestId('issue-submit').click();
  });

  expect(api.log.filter((l) => l.method === 'POST' && l.path === '/v1/issued-documents').map((l) => (l.body as { customerOrderRef?: string }).customerOrderRef)).toEqual(['4500-1182']);
});

test('The next document starts with the customer’s last order number, and issuing offers Save for next time', { tag: '@portal.issue-faster.save-after-issue' }, async ({ page, step }) => {
  const api = world();
  const created: unknown[] = [];
  await api.stub('**/v1/issuing/order-ref-suggestion**', (route) => route.fulfill({ json: { customerOrderRef: '4500-1182' } }));
  await api.stub('**/v1/saved-items**', (route) => {
    if (route.request().method() === 'POST') {
      created.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: item() });
    }
    return route.fulfill({ json: { items: [] } });
  });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open the issue form and pick the customer: the order number is filled from the last document', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed?view=documents`);
    await page.getByTestId('issue-open').click();
    await drawer.getByRole('combobox', { name: 'Client' }).fill('Al-Nour');
    await drawer.getByRole('option', { name: /Al-Nour/ }).first().click();
    await expect(drawer.getByLabel('Customer’s order no.')).toHaveValue('4500-1182');
    await expect(drawer.getByText('From this customer’s last document')).toBeVisible();
  });

  await step('Type a line and Issue: the sheet offers the line, ticked', async () => {
    await drawer.getByLabel('Description').fill('Design day');
    await drawer.getByLabel('Price', { exact: true }).fill('800');
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('save-for-next')).toBeVisible();
    await expect(page.getByTestId('save-for-next-line')).toBeChecked();
  });

  await step('Press Save: the line joins the price list', async () => {
    await page.getByTestId('save-for-next-save').click();
    await expect(page.getByText('Added to price list')).toBeVisible();
  });

  expect(created).toMatchObject([{ fromLine: { description: 'Design day', unitPrice: '800' } }]);
});
