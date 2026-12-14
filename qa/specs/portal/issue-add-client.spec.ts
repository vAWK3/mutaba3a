import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-1967 (MUT-1951 option C): the issue drawer's second view, the full Add client form, and the no-allocation line
 * (MUT-1966). The fake counts clients by their own number (`clientsByNumber`); the server's rule is its own tests'.
 * Written with the build, not run yet (sprint builder mode).
 */
const SAMI = customer(0).id;
const world = () =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Sami Khoury'],
    manualAllocation: true,
    clientsByNumber: true,
    registry: [{ taxId: '515234565', kind: 'company', name: 'Galilee Bakery Ltd', nameEn: 'Galilee Bakery Ltd', status: 'Active', active: true, address: '12 Hermon St, Nazareth' }],
  });

test('add a business client from the issue drawer and come back with it picked', { tag: '@portal.issue-add-client.issue-add-client-full-form' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog');

  await step('Open Issue a document, type a line of 10,000, then type Galilee Bakery in Client and choose Add client “Galilee Bakery”', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Description').fill('Brand design');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('10000');
    await drawer.getByLabel('Client').fill('Galilee Bakery');
    await page.getByRole('listbox').getByRole('option', { name: /Galilee Bakery/ }).click();
  });

  await step('Read the New client view', async () => {
    await expect(page.getByRole('dialog', { name: 'New client' })).toBeVisible();
    await expect(drawer.getByTestId('issue-client-back')).toContainText('Issue a document');
    await expect(drawer.getByRole('radio', { name: 'Business' })).toHaveAttribute('aria-checked', 'true');
    await expect(drawer.getByLabel('Business name')).toHaveValue('Galilee Bakery');
    await expect(drawer.getByLabel('Email')).toBeVisible();
    await expect(drawer.getByLabel('Address')).toBeVisible();
    expect(api.last('POST', /^\/v1\/customers$/)).toBeUndefined();
  });

  await step('Type 515234565 and office@galilee.example, then choose Save and continue', async () => {
    await drawer.getByLabel('VAT file or company number').fill('515234565');
    await expect(drawer.getByText(/Galilee Bakery Ltd/)).toBeVisible();
    await drawer.getByLabel('Email').fill('office@galilee.example');
    await drawer.getByTestId('issue-client-save').click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
    expect(api.last('POST', /^\/v1\/customers$/)?.body).toMatchObject({ kind: 'BUSINESS', taxId: '515234565', email: 'office@galilee.example' });
    await expect(drawer.getByTestId('issue-client-number')).toContainText('515234565');
    await expect(drawer.getByLabel('Description')).toHaveValue('Brand design');
    await expect(drawer.getByTestId('issue-allocation')).toBeVisible();
  });
});

test('back from New client returns to the invoice as it was', { tag: '@portal.issue-add-client.issue-add-client-back-keeps-draft' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog');

  await step('Open Issue a document, type a line, type Galilee Bakery in Client and choose Add client “Galilee Bakery”', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Description').fill('Brand design');
    await drawer.getByLabel('Client').fill('Galilee Bakery');
    await page.getByRole('listbox').getByRole('option', { name: /Galilee Bakery/ }).click();
    await expect(page.getByRole('dialog', { name: 'New client' })).toBeVisible();
  });

  await step('Choose Issue a document (back)', async () => {
    await drawer.getByTestId('issue-client-back').click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
    await expect(drawer.getByLabel('Description')).toHaveValue('Brand design');
    await expect(drawer.getByLabel('Client')).toHaveValue('Galilee Bakery');
    expect(api.last('POST', /^\/v1\/customers$/)).toBeUndefined();
  });
});

test('a client with no number: the no-allocation line, and Add number', { tag: '@portal.issue-add-client.issue-allocation-line-add-number' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog');
  const line = drawer.getByTestId('issue-allocation-skipped');

  await step('Open Issue a document, choose Sami Khoury (no number) and a line of 10,000', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Client').fill('Sami');
    await page.getByRole('listbox').getByRole('option', { name: /Sami Khoury/ }).click();
    await drawer.getByLabel('Description').fill('Brand design');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('10000');
  });

  await step('Read the line under the client', async () => {
    await expect(line).toContainText('No allocation number will be requested: the client has no number.');
    await expect(drawer.getByTestId('issue-submit')).toBeEnabled();
  });

  await step('Choose Add number, type 516123452 and choose Save and continue', async () => {
    await line.getByTestId('issue-allocation-add-number').click();
    await expect(page.getByRole('dialog', { name: 'Sami Khoury' })).toBeVisible();
    await expect(drawer.getByLabel('ID or VAT file number')).toBeFocused();
    await drawer.getByLabel('ID or VAT file number').fill('516123452');
    await drawer.getByTestId('issue-client-save').click();
    await expect.poll(() => api.last('PATCH', new RegExp(`^/v1/customers/${SAMI}$`))?.body).toMatchObject({ taxId: '516123452' });
    await expect(line).toHaveCount(0);
    await expect(drawer.getByTestId('issue-allocation')).toBeVisible();
  });
});
