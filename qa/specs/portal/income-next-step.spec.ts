import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, receivable } from '../../support/portalApi';

/**
 * MUT-1957 (ADR-558, option B): after money is recorded the drawer becomes a result card that renders the server's `next`.
 * The FakeApi answers `next` by the same table as server/src/issuing/next-step.ts, per client documents preference.
 * Written with the build (T2), not run yet.
 */
const C1 = customer(0).id;
const OWED = (n: number, gross: string, currency: 'ILS' | 'USD' = 'ILS') => receivable(n, { customerId: C1, gross, currency, dueDate: '2026-12-30' });
const api = (clientPreference: string, extra: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) =>
  new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference, invoicing: 'ready', ...extra });
const settleBodies = (fake: FakeApi) => fake.calls('POST', /\/settle(-and-issue)?$/).map((c) => c.body as Record<string, unknown>);

/** Income of the new navigation is one list: a row opens its drawer, and Record payment is in it. */
const openRow = (page: Page, index = 0) => page.getByTestId('income-row').filter({ hasText: 'Client 1' }).nth(index).locator('button.hp-idoc-row').click();
async function recordPayment(page: Page, index = 0) {
  await openRow(page, index);
  await page.getByTestId('record-payment-open').click();
}

test('Settling an owed of an On payment client with the control on issues its document, and the card shows it', { tag: '@portal.income-next-step.dwp-settle' }, async ({ page, step }) => {
  const fake = api('ON_PAYMENT', { receivables: [OWED(1, '3400.00')] });
  const drawer = page.getByRole('dialog', { name: /Record payment/ });

  await step("Open Owed and choose Record payment for Rami's 3,400 owed", async () => {
    await fake.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page);
    await expect(drawer).toBeVisible();
  });
  await step('Leave "Issue a tax invoice/receipt for this payment" on and record the payment', async () => {
    await expect(drawer.getByTestId('settle-issue')).toBeChecked();
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer.getByTestId('next-step')).toHaveAttribute('data-state', 'issued');
    await expect(drawer).toContainText('Document 1 issued.');
    await expect(drawer.getByLabel('Amount (ILS)')).toHaveCount(0);
  });
  await step('Choose Show on the card', async () => {
    await drawer.getByRole('button', { name: 'Show' }).click();
    await expect(page).toHaveURL(/\/documents\/issued\//);
  });
});

test('Settling an owed that has a transaction invoice issues the tax invoice/receipt in the same step', { tag: '@portal.income-next-step.prf-open-request' }, async ({ page, step }) => {
  const owed = OWED(1, '3400.00');
  const fake = api('PAYMENT_REQUEST_FIRST', { receivables: [owed], openRequests: [owed.id] });
  const drawer = page.getByRole('dialog', { name: /Record payment/ });

  await step('Open Owed and choose Record payment for the owed that has a transaction invoice, of a Transaction invoice first client', async () => {
    await fake.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page);
    await expect(drawer).toBeVisible();
  });
  await step('Record the payment', async () => {
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer.getByTestId('next-step')).toHaveAttribute('data-state', 'issued');
    await expect(drawer).toContainText('Document 1 issued.');
    expect(settleBodies(fake)[0]).not.toHaveProperty('issue');
  });
});

test('Settling a dollar owed with no transaction invoice offers the document; Later leaves it in To issue, Issue issues it', { tag: '@portal.income-next-step.prf-no-request-settle' }, async ({ page, step }) => {
  const fake = api('PAYMENT_REQUEST_FIRST', { receivables: [OWED(1, '2000.00', 'USD'), OWED(2, '2000.00', 'USD')] });
  const drawer = page.getByRole('dialog', { name: /Record payment/ });
  const record = async (index: number) => {
    await recordPayment(page, index);
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer.getByTestId('next-step')).toHaveAttribute('data-state', 'offer');
  };

  await step('Record the 2,000 USD payment for a Transaction invoice first client with no request', async () => {
    await fake.open(page, `/p/${OFFICE_A}/receivables`);
    await record(0);
    await expect(drawer.getByRole('button', { name: 'Issue a tax invoice/receipt' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Later' })).toBeVisible();
    expect(settleBodies(fake)[0]).not.toHaveProperty('issue');
  });
  await step('Choose Later on the card', async () => {
    await drawer.getByRole('button', { name: 'Later' }).click();
    await expect(drawer.getByRole('link', { name: 'Waits in To issue' })).toBeVisible();
    await drawer.getByTestId('next-step-done').click();
    await expect(drawer).toHaveCount(0);
  });
  await step('Record the second 2,000 USD payment and choose "Issue a tax invoice/receipt" on the card', async () => {
    await record(0);
    await drawer.getByRole('button', { name: 'Issue a tax invoice/receipt' }).click();
    await expect(drawer).toContainText('Document');
    await expect(drawer.getByTestId('next-step')).toHaveAttribute('data-state', 'issued');
  });
});

test('Recording 2,000 USD received for the same client offers the same document, and Issue opens the issue flow linked to the entry', { tag: '@portal.income-next-step.prf-no-request-received' }, async ({ page, step }) => {
  const fake = api('PAYMENT_REQUEST_FIRST');
  const income = page.getByRole('dialog', { name: 'New income' });
  const issue = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open Payments and choose + Add income, Received, 2,000 USD for Client 1', async () => {
    await fake.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('2000');
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: /More details/ }).click();
    await income.getByLabel('Currency').selectOption('USD');
  });
  await step('Save income', async () => {
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(income.getByTestId('next-step')).toHaveAttribute('data-state', 'offer');
    await expect(income.getByRole('button', { name: 'Later' })).toBeVisible();
    expect(fake.last('POST', /^\/v1\/income$/)?.body).toHaveProperty('offerAfterSaving');
  });
  await step('Choose "Issue a tax invoice/receipt" on the card', async () => {
    await income.getByRole('button', { name: 'Issue a tax invoice/receipt' }).click();
    await expect(issue).toBeVisible();
    await expect(issue.getByText('Total (USD)')).toBeVisible();
  });
});

test('Settling for a No document client says it is kept Without document, with a link that opens it', { tag: '@portal.income-next-step.nd-settle' }, async ({ page, step }) => {
  const fake = api('NO_DOCUMENT', { receivables: [OWED(1, '900.00')] });
  const drawer = page.getByRole('dialog', { name: /Record payment/ });

  await step('Record a payment for an owed of a No document client', async () => {
    await fake.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page);
    await expect(drawer.getByTestId('settle-issue')).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer.getByRole('link', { name: 'Kept in Without document' })).toBeVisible();
  });
  await step('Choose the link on the card', async () => {
    await drawer.getByRole('link', { name: 'Kept in Without document' }).click();
    await expect(page).toHaveURL(/withoutDocument/);
    await expect(drawer).toHaveCount(0);
  });
});

test('With "Offer to issue after saving" off, a Received says it waits in To issue and shows no button', { tag: '@portal.income-next-step.offer-off' }, async ({ page, step }) => {
  const fake = api('TAX_INVOICE_FIRST', { offerAfterSave: false });
  const income = page.getByRole('dialog', { name: 'New income' });

  await step('Start with "Offer to issue after saving" off and record 1,180 received for Client 1', async () => {
    await fake.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('1180');
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
  });
  await step('The card reads "Waits in To issue" with no Issue button', async () => {
    await expect(income.getByRole('link', { name: 'Waits in To issue' })).toBeVisible();
    await expect(income.getByRole('button', { name: /^Issue/ })).toHaveCount(0);
    expect(fake.last('POST', /^\/v1\/income$/)?.body).toMatchObject({ offerAfterSaving: false });
  });
});

test('Settling a dollar owed of an On payment client issues the document, with no shekel gate and never a bare "recorded"', { tag: '@portal.income-next-step.usd-not-silent' }, async ({ page, step }) => {
  const fake = api('ON_PAYMENT', { receivables: [OWED(1, '2000.00', 'USD')] });
  const drawer = page.getByRole('dialog', { name: /Record payment/ });

  await step('Open Record payment for a 2,000 USD owed of an On payment client', async () => {
    await fake.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page);
    await expect(drawer.getByTestId('settle-issue')).toBeChecked();
  });
  await step('Record the payment with the control on', async () => {
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer.getByTestId('next-step')).toHaveAttribute('data-state', 'issued');
    await expect(drawer).toContainText('Document 1 issued.');
  });
});

test('Issue all with one held names how many wait in To issue', { tag: '@portal.income-next-step.issue-all-waits' }, async ({ page, step }) => {
  const entry = (n: number) => ({ kind: 'owed' as const, id: `e0000000-0000-4000-8000-0000000000${40 + n}`, number: `CHG-${n}` });
  const fake = api('ON_PAYMENT', {
    documentsDue: [
      { kind: 'TAX_INVOICE', entry: entry(1), customerId: C1, amount: '500.00', date: '2026-12-01' },
      { kind: 'TAX_INVOICE', entry: entry(2), customerId: C1, amount: '700.00', date: '2026-12-02', held: true },
    ],
  });

  await step('Open Documents › To issue for a client with two documents due, one held by the Tax Authority', async () => {
    await fake.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    await expect(page.getByTestId(`due-issue-all-${C1}`)).toBeVisible();
  });
  await step('Choose Issue all for the client and confirm', async () => {
    await page.getByTestId(`due-issue-all-${C1}`).click();
    await page.getByRole('button', { name: 'Issue 2' }).click();
    await expect(page.getByTestId('toast-live')).toContainText('1 document issued for Client 1. 1 waits in To issue');
  });
});

test('Issue all that ends held opens a side panel that walks the held items one by one; the list only marks them', { tag: '@portal.income-next-step.issue-all-held-panel' }, async ({ page, step }) => {
  const entry = (n: number) => ({ kind: 'owed' as const, id: `e0000000-0000-4000-8000-0000000000${40 + n}`, number: `CHG-${n}` });
  const fake = api('ON_PAYMENT', {
    documentsDue: [
      { kind: 'TAX_INVOICE', entry: entry(1), customerId: C1, amount: '500.00', date: '2026-12-01' },
      { kind: 'TAX_INVOICE', entry: entry(2), customerId: C1, amount: '700.00', date: '2026-12-02', held: true },
    ],
  });
  const panel = page.getByRole('dialog', { name: 'Held · 1 of 1' });

  await step('Open Documents › To issue for a client with two documents due, one held by the Tax Authority', async () => {
    await fake.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    await expect(page.getByTestId(`due-issue-all-${C1}`)).toBeVisible();
  });
  await step('Choose Issue all for the client and confirm: the panel opens at the held item', async () => {
    await page.getByTestId(`due-issue-all-${C1}`).click();
    await page.getByRole('button', { name: 'Issue 2' }).click();
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('held-manual')).toBeVisible();
    await expect(panel.getByTestId('held-cancel')).toBeVisible();
  });
  await step('Close the panel: the row says Held and the group has a Held · 1 chip', async () => {
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId(`due-held-chip-${C1}`)).toContainText('Held · 1');
    await expect(page.getByTestId(`due-held-${entry(2).id}`)).toBeVisible();
  });
  await step('Open it from the chip and cancel the invoice: the owner\'s one choice is sent and the row is ordinary again', async () => {
    await page.getByTestId(`due-held-chip-${C1}`).click();
    await panel.getByTestId('held-cancel').click();
    await panel.getByRole('button', { name: 'Cancel the invoice' }).click();
    expect(fake.last('POST', /^\/v1\/issuing\/allocation-decisions$/)?.body).toEqual({ heldKey: `hold-${entry(2).id}`, choice: 'CANCEL' });
    await expect(page.getByTestId(`due-held-chip-${C1}`)).toHaveCount(0);
    await expect(page.getByTestId(`due-issue-${entry(2).id}`)).toBeVisible();
  });
});
