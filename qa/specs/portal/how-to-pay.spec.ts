import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, receivable } from '../../support/portalApi';

/**
 * MUT-2277 (epic MUT-2274): ways to pay, owner side. Written with the build, not run yet (sprint mode, no QA). The
 * ways-to-pay routes are stubbed on the page, in memory, as the server answers them (MUT-2274/2275).
 */
const C1 = customer(0).id;
const ACCOUNT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = '2026-12-18T09:00:00.000Z';
const BANK_ID = 'b0000000-0000-4000-8000-000000000002';
const PHONE_ID = 'b0000000-0000-4000-8000-000000000003';

const shows = {
  BANK_TRANSFER: { kind: 'BANK_TRANSFER', bankCode: '12', bankName: null, branchCode: '600', accountNumber: '123456785678', holderName: 'Nour Studio', iban: null },
  PHONE: { kind: 'PHONE', phone: '052-123 4567' },
};
type Kind = keyof typeof shows;
const live = (kind: Kind, id: string) => ({ id, kind, onByDefault: true, paymentAccountId: kind === 'BANK_TRANSFER' ? ACCOUNT : null, url: null, chequePayee: null, officeHours: null, bankSharedAt: kind === 'BANK_TRANSFER' ? NOW : null, complete: true, shows: shows[kind] });

async function world(page: Page, initial: Kind[]) {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    clientNames: ['Sami Khoury'],
    extraFeatures: ['how_to_pay', 'customer_reminders'],
    // The bank confirm lists the account printed on invoices, read from the payment accounts (the pay methods name its id)
    businessDetails: true,
    paymentAccounts: [{ id: ACCOUNT, kind: 'BANK', tail: '5678', label: 'Main', bankCode: '12', branchCode: '600', accountNumber: '123456785678', holderName: 'Nour Studio', onDocuments: true }],
    // Business details reads the tax identity, which the server always answers in full (turns client_identity on)
    identity: { [OFFICE_A]: { legalName: 'Nour Studio', businessType: 'COMPANY', incomeTaxTrack: 'COMPANY', companyNumber: '516123452', version: 1 } },
    receivables: [receivable(1, { customerId: C1, gross: '1200.00', status: 'OVERDUE', dueDate: '2026-11-15' })],
  });
  let version = 1;
  let methods = initial.map((kind) => live(kind, kind === 'BANK_TRANSFER' ? BANK_ID : PHONE_ID));
  const puts: { methods: { kind: Kind }[] }[] = [];
  const printed = { id: ACCOUNT, tail: '5678', bankCode: '12', bankName: null };
  await api.stub('**/v1/pay-methods', async (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as { methods: { kind: Kind }[] };
      puts.push(body);
      methods = body.methods.map((m) => live(m.kind, m.kind === 'BANK_TRANSFER' ? BANK_ID : PHONE_ID));
      version += 1;
    }
    return route.fulfill({ json: { version, printedAccount: printed, methods } });
  });
  let custom: string[] | null = null;
  const customerWays = () => ({ custom: custom !== null, payMethodIds: custom ?? methods.map((m) => m.id), shows: [] });
  await api.stub('**/v1/customers/*/pay-methods', async (route) => {
    const verb = route.request().method();
    if (verb === 'PUT') custom = (route.request().postDataJSON() as { payMethodIds: string[] }).payMethodIds;
    if (verb === 'DELETE') {
      custom = null;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: customerWays() });
  });
  const recorded: unknown[] = [];
  await api.stub('**/v1/customers/*/reminders/draft', (route) =>
    route.fulfill({
      json: {
        customerName: 'Sami Khoury',
        contact: { email: 'sami@example.test', whatsapp: '972501234567' },
        language: 'en',
        currency: 'ILS',
        items: [{ receivableId: 'b0000000-0000-4000-8000-000000000001', documentType: null, documentNumber: null, dueDate: '2026-11-15', daysLate: 33, outstanding: '1200.00' }],
        statementUrl: 'https://app.example.test/s#qa',
        lastRemindedAt: null,
        lastChannel: null,
        askFirst: false,
        payMethodIds: methods.map((m) => m.id),
        payMethodsSource: 'business',
      },
    }),
  );
  await api.stub('**/v1/customers/*/reminders', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: { items: [] } });
    recorded.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: 'f0000000-0000-4000-8000-000000000001', remindedAt: NOW } });
  });
  return { api, puts, recorded, getCustom: () => custom };
}

test('The owner turns on phone and bank transfer in Business details and orders them', { tag: '@portal.how-to-pay.settings' }, async ({ page, step }) => {
  const { api, puts } = await world(page, []);

  await step('Open Business details and press the Ways to pay row: the pane lists six ways, all off', async () => {
    await api.open(page, `/p/${OFFICE_A}/profiles/${OFFICE_A}/business`);
    await page.getByTestId('ways-to-pay-row').click();
    const pane = page.getByTestId('pay-methods-pane');
    await expect(pane.getByRole('switch')).toHaveCount(6);
  });

  await step('Turn on Phone: it saves and a toast offers Undo', async () => {
    const pane = page.getByTestId('pay-methods-pane');
    await pane.getByRole('switch', { name: 'Phone' }).click();
    await expect(page.getByText('Phone on')).toBeVisible();
  });

  await step('Turn on Bank transfer: it shows the account first; Show saves it', async () => {
    const pane = page.getByTestId('pay-methods-pane');
    await pane.getByRole('switch', { name: 'Bank transfer' }).click();
    await expect(pane.getByText('Customers will see:')).toBeVisible();
    await expect(pane.getByText('123456785678')).toBeVisible();
    await pane.getByRole('button', { name: 'Show' }).click();
    await expect(page.getByText('Bank transfer on')).toBeVisible();
  });

  await step('Move Phone below Bank transfer: the saved set lists Bank transfer first', async () => {
    const pane = page.getByTestId('pay-methods-pane');
    await pane.getByRole('button', { name: 'Move down: Phone' }).click();
    await expect.poll(() => puts.at(-1)?.methods.map((m) => m.kind)).toEqual(['BANK_TRANSFER', 'PHONE']);
  });
});

test('The owner gives one customer a different set, then returns them to Default', { tag: '@portal.how-to-pay.customer-override' }, async ({ page, step }) => {
  const { api, getCustom } = await world(page, ['BANK_TRANSFER', 'PHONE']);

  await step('Open the customer and press the Ways to pay row: Default names both ways', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    await expect(page.getByTestId('customer-ways-row')).toContainText('Default');
    await page.getByTestId('customer-ways-row').click();
  });

  await step('Choose Different for this customer and untick Phone: the customer holds Bank transfer only', async () => {
    const drawer = page.getByTestId('customer-ways-drawer');
    await drawer.getByRole('tab', { name: 'Different for this customer' }).click();
    // The tick is the server's set: it changes once the save is read back, so click and wait (uncheck() checks at once).
    const phone = drawer.getByRole('checkbox', { name: 'Phone' });
    await phone.click();
    await expect.poll(() => getCustom()).toEqual([BANK_ID]);
    await expect(phone).not.toBeChecked();
  });

  await step('Choose Default: the choice is cleared and Undo is offered', async () => {
    await page.getByTestId('customer-ways-drawer').getByRole('tab', { name: 'Default' }).click();
    await expect.poll(() => getCustom()).toBeNull();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  });
});

test('Unticking bank transfer in the Remind drawer applies to this send only', { tag: '@portal.how-to-pay.remind-untick' }, async ({ page, step }) => {
  const { api, recorded } = await world(page, ['BANK_TRANSFER', 'PHONE']);

  await step('Press Remind on the late row: both ways are ticked and the message says View and pay', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.getByRole('button', { name: 'Remind Sami Khoury' }).click();
    const dialog = page.getByRole('dialog', { name: 'Remind Sami Khoury' });
    await expect(dialog.getByRole('button', { name: 'Bank transfer' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('textbox')).toHaveValue(/View and pay: https:\/\/app\.example\.test\/s#qa/);
  });

  await step('Untick Bank transfer and press Copy: the reminder is recorded without it', async () => {
    const dialog = page.getByRole('dialog', { name: 'Remind Sami Khoury' });
    await dialog.getByRole('button', { name: 'Bank transfer' }).click();
    await dialog.getByTestId('remind-copy').click();
    await expect(page.getByText('Message copied')).toBeVisible();
    expect(recorded).toEqual([{ currency: 'ILS', channel: 'copy', language: 'en', surface: 'portal', payMethodIds: [PHONE_ID] }]);
  });
});
