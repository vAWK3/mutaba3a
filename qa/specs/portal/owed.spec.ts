import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, receivable } from '../../support/portalApi';

/** MUT-2212: Remind from Owed. Written with the build, not run yet (sprint mode, no QA). The reminder routes are stubbed on the page. */
const C1 = customer(0).id;
const NOW = '2026-12-18T09:00:00.000Z';

const draft = (over: Record<string, unknown> = {}) => ({
  customerName: 'Sami Khoury',
  contact: { email: 'sami@example.test', whatsapp: '972501234567' },
  language: 'en',
  currency: 'ILS',
  items: [{ receivableId: 'b0000000-0000-4000-8000-000000000001', documentType: null, documentNumber: null, dueDate: '2026-11-15', daysLate: 33, outstanding: '1200.00' }],
  statementUrl: 'https://app.example.test/s#qa',
  lastRemindedAt: null,
  lastChannel: null,
  askFirst: false,
  ...over,
});

async function world(page: import('@playwright/test').Page, over: Record<string, unknown> = {}) {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    clientNames: ['Sami Khoury'],
    extraFeatures: ['customer_reminders'],
    receivables: [receivable(1, { customerId: C1, gross: '1200.00', status: 'OVERDUE', dueDate: '2026-11-15' })],
  });
  const recorded: unknown[] = [];
  await page.route('**/v1/customers/*/reminders/draft', (route) => route.fulfill({ json: draft(over) }));
  await page.route('**/v1/customers/*/reminders', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: { items: [] } });
    recorded.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: 'f0000000-0000-4000-8000-000000000001', remindedAt: NOW } });
  });
  return { api, recorded };
}

test('Remind from a late Owed row opens one drawer and Copy records it', { tag: '@portal.owed.remind' }, async ({ page, step }) => {
  const { api, recorded } = await world(page);

  await step('Open Owed and press Remind on the late row', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.getByRole('button', { name: 'Remind Sami Khoury' }).click();
    await expect(page.getByRole('dialog', { name: 'Remind Sami Khoury' })).toBeVisible();
  });

  await step('Read the message and press Copy', async () => {
    const dialog = page.getByRole('dialog', { name: 'Remind Sami Khoury' });
    await expect(dialog.getByRole('textbox')).toHaveValue(/Statement: https:\/\/app\.example\.test\/s#qa/);
    await dialog.getByTestId('remind-copy').click();
    await expect(page.getByText('Message copied')).toBeVisible();
  });

  expect(recorded).toEqual([{ currency: 'ILS', channel: 'copy', language: 'en', surface: 'portal' }]);
});

test('A customer reminded 3 days ago is asked once before another reminder', { tag: '@portal.owed.remind-again' }, async ({ page, step }) => {
  const { api, recorded } = await world(page, { askFirst: true, lastRemindedAt: '2026-12-15T09:00:00.000Z', lastChannel: 'whatsapp' });

  await step('Open Remind and press Copy', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.getByRole('button', { name: 'Remind Sami Khoury' }).click();
    const dialog = page.getByRole('dialog', { name: 'Remind Sami Khoury' });
    await dialog.getByTestId('remind-copy').click();
    await expect(dialog.getByText(/You reminded them \d+ days? ago on WhatsApp\. Remind again\?/)).toBeVisible();
    expect(recorded).toEqual([]);
  });

  await step('Press Remind again', async () => {
    await page.getByTestId('remind-again').click();
    await expect(page.getByText('Message copied')).toBeVisible();
  });
  expect(recorded).toHaveLength(1);
});

test('Owed can be grouped by customer and the choice is remembered', { tag: '@portal.owed.by-customer' }, async ({ page, step }) => {
  const { api } = await world(page);

  await step('Open Owed and choose By customer', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.getByRole('tab', { name: 'By customer' }).click();
    await expect(page.getByRole('table', { name: 'By customer' })).toContainText('Sami Khoury');
  });

  await step('Open Owed again', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await expect(page.getByRole('tab', { name: 'By customer' })).toHaveAttribute('aria-selected', 'true');
  });
});
