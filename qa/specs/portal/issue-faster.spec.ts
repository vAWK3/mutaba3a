import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, uid } from '../../support/portalApi';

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

/** MUT-2217 gaps: the order number a customer's last document carried, the sheet after issuing, the lines typed three times. */
const QUOTE = uid(0xd0, 500);
const C1 = customer(0).id;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const issuedBodies = (api: FakeApi) => api.log.filter((l) => l.method === 'POST' && l.path === '/v1/issued-documents').map((l) => l.body as { customerOrderRef?: string });

test('A new document starts with the customer’s last order number; typing replaces it', { tag: '@portal.issue-faster.order-prefill' }, async ({ page, step }) => {
  const api = world();
  await api.stub('**/v1/issuing/order-ref-suggestion**', (route) => route.fulfill({ json: { customerOrderRef: '4500-1182' } }));
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open the issue form, choose Quote and the customer', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed?view=documents`);
    await page.getByTestId('issue-open').click();
    await drawer.getByRole('radio', { name: 'Quote' }).click();
    await drawer.getByRole('combobox', { name: 'Client' }).fill('Al-Nour');
    await drawer.getByRole('option', { name: /Al-Nour/ }).first().click();
  });

  await step('The order number starts with the one from the customer’s last document', async () => {
    await expect(drawer.getByTestId('issue-order-ref')).toHaveValue('4500-1182');
    await expect(drawer.getByText('From this customer’s last document')).toBeVisible();
  });

  await step('Type another order number and issue', async () => {
    await drawer.getByTestId('issue-order-ref').fill('PO-77');
    await expect(drawer.getByTestId('issue-order-ref')).toHaveValue('PO-77');
    await expect(drawer.getByText('From this customer’s last document')).toHaveCount(0);
    await drawer.getByLabel('Description').fill('Brand identity');
    await drawer.getByLabel('Price', { exact: true }).fill('4000');
    await drawer.getByTestId('issue-submit').click();
  });

  expect(issuedBodies(api).map((b) => b.customerOrderRef)).toEqual(['PO-77']);
});

test('Issuing from a quote keeps the quote’s order number, not the customer’s last', { tag: '@portal.issue-faster.order-from-quote' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Al-Nour Development'],
    extraFeatures: ['saved_items', 'quotes'],
    documentFeatures: { actions: true },
    issuedDocs: { [OFFICE_A]: [{ docType: 'QUOTE', number: 7, customerId: C1, customerName: 'Al-Nour Development', gross: '0.00', documentDate: daysAgo(4), lines: [{ description: 'Brand identity', unitPrice: '4000.00' }] }] },
  });
  await api.stub('**/v1/issuing/order-ref-suggestion**', (route) => route.fulfill({ json: { customerOrderRef: '4500-1182' } }));
  api.patchAnswer(`**/v1/issued-documents/${QUOTE}/convert-start**`, (body) => ({ ...body, start: { ...(body.start as Record<string, unknown>), customerOrderRef: 'QUOTE-PO-9' } }));
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open the quote and choose Issue from quote', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued/${QUOTE}`);
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Issue from quote' }).click();
    await expect(drawer.getByTestId('issue-order-ref')).toHaveValue('QUOTE-PO-9');
  });

  await step('Issue the document', async () => {
    await drawer.getByTestId('issue-submit').click();
    await page.getByTestId('save-for-next-skip').click();
    await expect(page.getByTestId('issued-from-quote')).toBeVisible();
  });

  expect(issuedBodies(api).map((b) => b.customerOrderRef)).toEqual(['QUOTE-PO-9']);
});

/** The price-list routes, kept in memory so a saved item shows on the Price list page. */
async function priceListRoutes(api: FakeApi): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = [];
  await api.stub('**/v1/saved-items**', (route) => {
    if (route.request().method() === 'POST') {
      const sent = route.request().postDataJSON() as { fromLine?: { description: string; language: string; kind: string; unitPrice: string; currency: string } };
      const line = sent.fromLine!;
      const created = item({ id: `b${items.length}111111-1111-4111-8111-111111111111`, names: { [line.language]: line.description }, kind: line.kind, unitPrice: line.unitPrice, currency: line.currency });
      items.push(created);
      return route.fulfill({ status: 201, json: created });
    }
    return route.fulfill({ json: { items } });
  });
  return items;
}

const issueTypedLine = async (page: import('@playwright/test').Page, api: FakeApi) => {
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await api.open(page, `/p/${OFFICE_A}/owed?view=documents`);
  await page.getByTestId('issue-open').click();
  await drawer.getByRole('radio', { name: 'Quote' }).click();
  await drawer.getByRole('combobox', { name: 'Client' }).fill('Al-Nour');
  await drawer.getByRole('option', { name: /Al-Nour/ }).first().click();
  await drawer.getByLabel('Description').fill('Logo refresh');
  await drawer.getByLabel('Price', { exact: true }).fill('1200');
  await drawer.getByTestId('issue-submit').click();
  return drawer;
};

test('After issuing, Save for next time offers the typed line ticked and Save adds it to the Price list', { tag: '@portal.issue-faster.save-for-next' }, async ({ page, step }) => {
  const api = world();
  const items = await priceListRoutes(api);

  await step('Issue a quote with a typed line', async () => {
    await issueTypedLine(page, api);
  });

  await step('The sheet offers the line, ticked', async () => {
    await expect(page.getByTestId('save-for-next')).toContainText('Save for next time?');
    await expect(page.getByTestId('save-for-next')).toContainText('Logo refresh');
    await expect(page.getByTestId('save-for-next-line')).toBeChecked();
  });

  await step('Press Save', async () => {
    await page.getByTestId('save-for-next-save').click();
    await expect(page.getByText('Added to price list')).toBeVisible();
    expect(items).toHaveLength(1);
  });

  await step('Open the Price list: the item is there with its price', async () => {
    await page.goto(`/p/${OFFICE_A}/price-list`);
    await expect(page.getByTestId('price-list-item')).toContainText('Logo refresh');
    await expect(page.getByTestId('price-list-item')).toContainText('1,200.00');
  });
});

test('Not now on the Save for next time sheet saves nothing', { tag: '@portal.issue-faster.save-for-next-skip' }, async ({ page, step }) => {
  const api = world();
  const items = await priceListRoutes(api);

  await step('Issue a quote with a typed line', async () => {
    await issueTypedLine(page, api);
    await expect(page.getByTestId('save-for-next')).toBeVisible();
  });

  await step('Press Not now', async () => {
    await page.getByTestId('save-for-next-skip').click();
    await expect(page.getByTestId('save-for-next')).toHaveCount(0);
    await expect(page.getByTestId('issued-doc-title')).toContainText('Quote');
    expect(items).toHaveLength(0);
    expect(api.log.some((l) => l.method === 'POST' && l.path.startsWith('/v1/saved-items'))).toBe(false);
  });
});

test('A line typed three times in recent documents shows in the picker and fills the line', { tag: '@portal.issue-faster.from-documents' }, async ({ page, step }) => {
  const seed = (n: number) => ({ docType: 'QUOTE' as const, number: n, customerId: C1, customerName: 'Al-Nour Development', gross: '0.00', documentDate: daysAgo(n), lines: [{ description: 'Site visit', unitPrice: '350.00' }] });
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Al-Nour Development'],
    extraFeatures: ['saved_items', 'quotes'],
    documentFeatures: { actions: true },
    issuedDocs: { [OFFICE_A]: [seed(1), seed(2), seed(3), { ...seed(4), lines: [{ description: 'Once only', unitPrice: '90.00' }] }] },
  });
  await api.stub('**/v1/saved-items**', (route) => route.fulfill({ json: { items: [] } }));
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open the issue form and type the first letters of the line', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed?view=documents`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Description').fill('Site');
    await expect(page.getByTestId('line-picker-option')).toHaveCount(1);
    await expect(page.getByTestId('line-picker-option')).toContainText('Site visit');
  });

  await step('A line used only once is not offered', async () => {
    await drawer.getByLabel('Description').fill('Once');
    await expect(page.getByTestId('line-picker-option')).toHaveCount(0);
    await drawer.getByLabel('Description').fill('Site');
  });

  await step('Pick the suggestion: the description and the price fill', async () => {
    await page.getByTestId('line-picker-option').first().click();
    await expect(drawer.getByLabel('Description')).toHaveValue('Site visit');
    await expect(drawer.getByLabel('Price', { exact: true })).toHaveValue('350.00');
  });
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
