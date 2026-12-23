import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, customerSummary } from '../../support/portalApi';

/** MUT-1899 (ADR-662 d6): the optional "No tax ID" gap lives in the client's details, and once on Home. */

const C1 = customer(0).id;

test('A client with no tax ID shows "No tax ID" and Add in its details; saving a number clears the flag', { tag: '@portal.client-tax-id.details-flag' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', lastPaymentOn: null, status: 'UP_TO_DATE', matters: [] })],
  });
  const card = page.getByRole('region', { name: 'Details' });

  await step('Open Client 1, Details: the flag and Add show', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=details`);
    await expect(page.getByRole('heading', { level: 1, name: 'Client 1' })).toBeVisible();
    await expect(card.getByTestId('client-no-tax-id')).toContainText('No tax ID');
  });

  await step('Choose Add, type a company number and Save', async () => {
    await card.getByTestId('client-no-tax-id').getByRole('button', { name: 'Add' }).click();
    await card.getByLabel('ID or VAT file number').fill('512345679');
    await card.getByRole('button', { name: 'Save' }).click();
  });

  await step('The card shows the number and no flag', async () => {
    await expect(card.getByTestId('client-tax-id')).toContainText('512345679');
    await expect(card.getByTestId('client-no-tax-id')).toHaveCount(0);
    expect(api.last('PATCH', new RegExp(`^/v1/customers/${C1}$`))?.body).toMatchObject({ taxId: '512345679' });
  });
});

test('Home counts the clients without a tax ID once and opens the first one', { tag: '@portal.client-tax-id.home-line' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 3,
    clientNames: ['Nasser', 'Haddad', 'Cohen'],
    // Cohen has a number already.
    clientTaxIds: [null, null, '512345679'],
    customerSummaries: [],
  });

  await step('Open Home: the line counts two', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    const line = page.getByRole('region', { name: 'Clients without a tax ID' });
    await expect(line).toBeVisible();
    await expect(line).toContainText('2 clients without a tax ID');
  });

  await step('Choose the line: the first client by name opens with the flag', async () => {
    await page.getByRole('link', { name: 'Show clients without a tax ID' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Haddad' })).toBeVisible();
    await expect(page.getByTestId('client-no-tax-id')).toBeVisible();
  });
});
