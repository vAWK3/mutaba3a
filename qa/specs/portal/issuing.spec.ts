import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, payment, uid } from '../../support/portalApi';

/**
 * MUT-1868 (epic MUT-566, ADR-544): issuing in the income's currency with the shekel equivalent. The fake API plays the
 * server's part (the rules, the preview's frozen fx, 0% export for a client abroad, the person's own rate); the money
 * rules are the server's own tests'. Written with the build, not run yet.
 */
const C1 = customer(0).id;
const ENTRY = 'e0000000-0000-4000-8000-000000000043';
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const toIssue = `/p/${OFFICE_A}/documents/to-issue`;

const world = (country: string | null) =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Northwind Labs'],
    clientCountries: [country],
    foreignCurrency: { rates: { USD: '3.6420' }, rateDate: '2026-12-11' },
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0043' }, customerId: C1, amount: '4250.00', currency: 'USD', date: daysAgo(1) }],
  });

const issuePreviews = (api: FakeApi) => api.log.filter((l) => l.method === 'POST' && /^\/v1\/issued-documents\/preview$/.test(l.path)).map((l) => l.body as Record<string, unknown>);

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

test('a USD owed issues in dollars with the shekel equivalent, the official rate and its date', { tag: '@portal.issuing.foreign-currency-invoice' }, async ({ page, step }) => {
  const api = world('IL');
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open To issue and choose Issue on the 4,250.00 USD owed of a client in Israel', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(drawer).toBeVisible();
  });

  await step('Read the totals and the Shekel equivalent group', async () => {
    await expect(drawer.getByText('Total (USD)')).toBeVisible();
    const group = drawer.getByTestId('issue-shekel');
    await expect(group.getByText('Shekel equivalent')).toBeVisible();
    // The owed's 4,250.00 is the invoice's total (VAT included), so its shekel gross is 4,250 × 3.6420.
    await expect(group.getByTestId('shekel-gross')).toContainText('15,478');
    await expect(group.getByTestId('rate-row')).toContainText('Official rate 3.6420');
    await expect(drawer.getByTestId('vat-treatment')).toHaveCount(0);
    expect(issuePreviews(api).at(-1)).toMatchObject({ currency: 'USD' });
  });

  await step('Choose Issue the tax invoice', async () => {
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('toast-live')).toContainText('issued.');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ currency: 'USD', docType: 'TAX_INVOICE' });
  });
});

test('a client abroad starts on 0% export, with a switch back to VAT on this document', { tag: '@portal.issuing.export-zero-rated' }, async ({ page, step }) => {
  const api = world('DE');
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const chip = drawer.getByRole('button', { name: /Germany · / });

  await step('Open To issue and choose Issue on the 4,250.00 USD owed of a client in Germany', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(drawer).toBeVisible();
  });

  await step('Read the chip under the client', async () => {
    await expect(chip).toContainText('Germany · 0% VAT · export of services');
    await expect(drawer.getByTestId('shekel-vat')).toContainText('0.00');
  });

  await step('Choose VAT in the chip’s menu, then 0% VAT · export of services again', async () => {
    await chip.click();
    await page.getByRole('menuitem', { name: /^VAT/ }).click();
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ vatTreatment: 'STANDARD' });
    await chip.click();
    await page.getByRole('menuitem', { name: '0% VAT · export of services' }).click();
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ vatTreatment: 'ZERO_RATED_EXPORT' });
  });

  await step('Choose Issue the tax invoice', async () => {
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('toast-live')).toContainText('issued.');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ currency: 'USD', vatTreatment: 'ZERO_RATED_EXPORT' });
  });
});

test('set your own rate from Change; the shekel figures follow it and the issue carries it', { tag: '@portal.issuing.your-rate' }, async ({ page, step }) => {
  const api = world('DE');
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const row = drawer.getByTestId('rate-row');
  const field = page.getByRole('textbox', { name: 'Rate' });

  await step('Open To issue and choose Issue on the 4,250.00 USD owed of a client in Germany', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(row).toContainText('Official rate 3.6420');
  });

  await step('Choose Change on the rate row, clear the field, then type 3.6', async () => {
    await drawer.getByTestId('rate-change').click();
    await field.fill('');
    await expect(page.getByText('Enter a rate above zero.')).toBeVisible();
    await expect(page.getByTestId('rate-done')).toBeDisabled();
    await field.fill('3.6');
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ fxRateOverride: { rate: '3.6' } });
    await expect(page.getByTestId('rate-reference')).toContainText('Official rate 3.6420');
    await expect(drawer.getByTestId('shekel-gross')).toContainText('15,300');
  });

  await step('Choose Done', async () => {
    await page.getByTestId('rate-done').click();
    await expect(row).toContainText('Your rate 3.6000');
  });

  await step('Choose Change again and Use the official rate', async () => {
    await drawer.getByTestId('rate-change').click();
    await page.getByTestId('rate-use-official').click();
    await expect(row).toContainText('Official rate 3.6420');
  });

  await step('Choose Change, type 3.6000 and Done, then Issue the tax invoice', async () => {
    await drawer.getByTestId('rate-change').click();
    await field.fill('3.6000');
    await page.getByTestId('rate-done').click();
    await expect(row).toContainText('Your rate 3.6000');
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('toast-live')).toContainText('issued.');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ fxRateOverride: { rate: '3.6000' } });
  });
});

test('a client has a country; abroad the tax number is free text; a client with none is asked once', { tag: '@portal.issuing.client-country' }, async ({ page, step }) => {
  const api = world(null);
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open Add a client, choose Business, type Northwind Labs and choose Germany in Country', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await page.getByRole('button', { name: /^Add client/ }).first().click();
    const form = page.getByRole('dialog');
    await form.getByRole('radio', { name: 'Business' }).click();
    await form.getByLabel('Business name').fill('Northwind Labs GmbH');
    await form.getByLabel('Country').selectOption('DE');
  });

  await step('Type the tax number DE 123456789 and add the client', async () => {
    const form = page.getByRole('dialog');
    await form.getByLabel('Tax number (optional)').fill('DE 123456789');
    await form.getByRole('button', { name: 'Add' }).click();
    expect(api.last('POST', /^\/v1\/customers$/)?.body).toMatchObject({ country: 'DE', taxId: 'DE 123456789' });
  });

  await step('Open To issue and choose Issue on a USD owed of a client with no country', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(drawer.getByTestId('country-ask')).toContainText('Where is Northwind Labs based?');
    await expect(drawer.getByTestId('issue-shekel')).toBeVisible();
  });

  await step('Choose Abroad, pick Germany and choose Save', async () => {
    await drawer.getByTestId('country-abroad').click();
    await drawer.getByTestId('country-select').selectOption('DE');
    expect(api.last('PATCH', new RegExp(`^/v1/customers/${C1}$`))).toBeUndefined();
    await drawer.getByTestId('country-save').click();
    await expect(drawer.getByRole('button', { name: /Germany · / })).toBeVisible();
    expect(api.last('PATCH', new RegExp(`^/v1/customers/${C1}$`))?.body).toMatchObject({ country: 'DE' });
  });
});

/** MUT-1856 (epic MUT-1401, ADR-541): a business profile fills its own tax details before it issues. Written with the build, not run yet. */
const taxWorld = (role?: 'BOOKKEEPER') =>
  new FakeApi({
    profiles: [role ? { ...office(OFFICE_A, 'Nour Studio'), owned: false, firm: true, role } : office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    identity: { [OFFICE_A]: {} },
    taxDetailsRequired: true,
    clients: 1,
    clientNames: ['Northwind Labs'],
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0043' }, customerId: C1, amount: '4250.00', currency: 'ILS', date: daysAgo(1) }],
  });

test('an owner fills the missing tax details in the issue drawer and Issue saves them and issues', { tag: '@portal.issuing.issue-profile-tax-identity-missing-owner' }, async ({ page, step }) => {
  const api = taxWorld();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open To issue and choose Issue on an owed of a business whose tax details are empty', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(drawer).toBeVisible();
  });

  await step('Read the card at the top of the drawer', async () => {
    const card = drawer.getByTestId('tax-details-card');
    await expect(card).toBeVisible();
    await expect(card.getByText('Business type')).toBeVisible();
    await expect(card.getByTestId('tax-details-legalName')).toBeVisible();
    await expect(drawer.getByTestId('issue-blocked')).toHaveCount(0);
  });

  await step('Press Issue with the fields empty', async () => {
    await drawer.getByTestId('issue-submit').click();
    await expect(drawer.getByText('Needed to issue').first()).toBeVisible();
    expect(api.last('POST', /^\/v1\/issued-documents$/)).toBeUndefined();
    expect(api.last('PUT', /tax-identity$/)).toBeUndefined();
  });

  await step('Choose Company, type the legal name and a company number, then choose Issue the tax invoice', async () => {
    const card = drawer.getByTestId('tax-details-card');
    await card.getByLabel('Company', { exact: true }).check();
    await card.getByTestId('tax-details-legalName').fill('Nour Studio Ltd');
    await card.getByTestId('tax-details-companyNumber').fill('515234566');
    await expect(card.getByText('Not a valid number')).toBeVisible();
    await card.getByTestId('tax-details-companyNumber').fill('515234565');
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('toast-live')).toContainText('issued.');
    expect(api.last('PUT', /tax-identity$/)?.body).toEqual({ businessType: 'COMPANY', legalName: 'Nour Studio Ltd', companyNumber: '515234565' });
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ docType: 'TAX_INVOICE' });
  });
});

test('a bookkeeper sees what is missing, cannot issue, and reminds the owner once', { tag: '@portal.issuing.issue-profile-tax-identity-missing-bookkeeper' }, async ({ page, step }) => {
  const api = taxWorld('BOOKKEEPER');
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const card = drawer.getByTestId('tax-details-card');

  await step('Open To issue as a bookkeeper and choose Issue on an owed of a business whose tax details are empty', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(drawer).toBeVisible();
  });

  await step('Read the card', async () => {
    await expect(card.getByTestId('tax-details-missing')).toContainText('Missing: Business type · Legal name');
    await expect(card.getByRole('textbox')).toHaveCount(0);
    await expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    await expect(drawer.getByRole('button', { name: 'Preview the PDF' })).toBeVisible();
  });

  await step('Choose Remind the owner', async () => {
    await card.getByTestId('tax-details-remind').click();
    await expect(card.getByTestId('tax-details-reminded')).toContainText(/Reminder sent · \d\d:\d\d/);
    await expect(card.getByTestId('tax-details-remind')).toHaveCount(0);
    expect(api.log.filter((l) => l.method === 'POST' && /tax-identity\/remind$/.test(l.path))).toHaveLength(1);
  });
});

/** MUT-1959: the printed notes label has its own key (hosted.issue.printedNotes); the internal notes keep hosted.issue.notes.*. */
test('the issue drawer labels its Notes field in Arabic with no missing-translation warning', { tag: '@portal.issuing.drawer-notes-label' }, async ({ page, step }) => {
  const api = world('IL');
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (/Translation not a string/.test(message.text())) warnings.push(message.text());
  });

  await step('Open the portal in Arabic, then To issue, and choose Issue on an owed', async () => {
    await api.open(page, toIssue, 'ar');
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  await step('Read the label of the notes field in the drawer', async () => {
    await expect(page.getByRole('dialog').getByLabel('ملاحظات', { exact: true })).toBeVisible();
    expect(warnings).toEqual([]);
  });
});

/** MUT-1958: Israel chosen in the client's details saves as IL (null is "no country", which the drawer asks about). */
test('a country set in the client details is not asked again on the invoice', { tag: '@portal.issuing.client-country-set-in-details' }, async ({ page, step }) => {
  const api = world('AU');
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open the page of a client whose country is Australia, choose Add details, choose Israel in Country and Save', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=details`);
    await page.getByRole('button', { name: 'Add details' }).click();
    await page.getByLabel('Country').selectOption({ label: 'Israel' });
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.last('PATCH', new RegExp(`^/v1/customers/${C1}$`))?.body).toMatchObject({ country: 'IL' });
  });

  await step('Open To issue and choose Issue on a USD owed of that client', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(drawer.getByTestId('issue-shekel')).toBeVisible();
    await expect(drawer.getByTestId('country-ask')).toHaveCount(0);
  });
});

/** MUT-1952: a refused issue is always on screen, in focus, and the draft is kept. Written with the build, not run yet. */
test('a refused issue shows its line in focus and keeps the draft', { tag: '@portal.issuing.refusal-visible' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Northwind Labs'],
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0043' }, customerId: C1, amount: '250.00', currency: 'ILS', date: daysAgo(1) }],
    issueRefusal: { status: 422, code: 'VALIDATION_FAILED', details: { reason: 'ALLOCATION_REFUSED', errors: [] } },
  });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open To issue and choose Issue on the owed', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(drawer).toBeVisible();
  });

  await step('Choose Issue the tax invoice and the server refuses it', async () => {
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(drawer.getByTestId('issue-refusal')).toBeVisible();
  });

  await step('Read the line', async () => {
    await expect(drawer.getByTestId('issue-refusal')).toContainText("The Tax Authority refused the allocation number. Check the client's number and the amounts.");
    await expect(drawer.getByTestId('issue-refusal')).toBeFocused();
    await expect(drawer.getByTestId('issue-refusal')).toBeInViewport();
    await expect(drawer.getByTestId('issue-submit')).toBeVisible();
  });
});

/**
 * MUT-1956 (epic MUT-566, ADR-558, option A): money received asks for the customer first, in the issue drawer's client
 * field. The fake API lists a Received with no client under No client (NEEDS_CUSTOMER), writes the chosen client to it
 * (PUT /v1/payments/{id}/client) and previews NO_CUSTOMER for a Skip over the threshold. Written with the build, not run
 * (sprint, Basel 2026-12-19).
 */
const NO_CLIENT = (amount: string) => {
  const paid = payment(56, { customerId: null, amount, receivedOn: daysAgo(1), mine: true });
  return {
    paid,
    api: new FakeApi({
      profiles: [office(OFFICE_A, 'Nour Studio')],
      invoicing: 'ready',
      clients: 1,
      manualAllocation: true,
      payments: [paid],
      // MUT-2594: the flag production has on. Only with it does the drawer focus the client field by itself.
      extraFeatures: ['issue_first'],
      documentsDue: [{ kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: paid.id, number: paid.number }, customerId: null, amount, date: daysAgo(1), issuable: false, reason: 'NEEDS_CUSTOMER' }],
    }),
  };
};
const issueBodies = (api: FakeApi) => api.log.filter((l) => l.method === 'POST' && /^\/v1\/issued-documents$/.test(l.path)).map((l) => l.body as Record<string, unknown>);
const issueDrawer = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Issue a document' });
const openNoClientRow = async (page: import('@playwright/test').Page, api: FakeApi, paidId: string) => {
  await api.open(page, toIssue);
  const group = page.getByTestId('due-group-none');
  await expect(group.getByRole('heading', { level: 3 })).toHaveText('No client');
  await page.getByTestId(`due-choose-client-${paidId}`).click();
  await expect(issueDrawer(page)).toBeVisible();
};

test('Recording money received with no client ends on Choose a client, which opens the issue drawer on the customer step', { tag: '@portal.issuing.customer-first-received-asks' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', clients: 1 });
  const income = page.getByRole('dialog', { name: 'New income' });

  await step('Open Payments, choose + Add income, Received, 2,000 with no client, and save', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('2000');
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(income.getByTestId('next-step')).toHaveAttribute('data-state', 'needs_customer');
    await expect(income.getByRole('button', { name: /^Issue/ })).toHaveCount(0);
  });
  await step('Choose Choose a client on the card', async () => {
    await income.getByTestId('next-step-choose-customer').click();
    await expect(issueDrawer(page)).toBeVisible();
    await expect(issueDrawer(page).getByLabel('Client')).toHaveValue('');
    await expect(issueDrawer(page).getByTestId('issue-skip-customer')).toHaveText('Skip (private sale)');
  });
});

test('Choosing a client for a no-client Received waits for Add the client to the income, then issues to that client', { tag: '@portal.issuing.customer-first-choose-and-issue' }, async ({ page, step }) => {
  const { api, paid } = NO_CLIENT('2000.00');
  const drawer = issueDrawer(page);

  await step('Open To issue and choose Choose a client on the 2,000 Received under No client', async () => {
    await openNoClientRow(page, api, paid.id);
  });
  await step('Pick Client 1', async () => {
    await drawer.getByLabel('Client').fill('Client 1');
    await drawer.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await expect(drawer.getByText('The income is recorded with no client')).toBeVisible();
    await expect(page.getByTestId('issue-submit')).toBeDisabled();
  });
  await step('Choose Add the client to the income', async () => {
    await drawer.getByTestId('issue-add-to-income').click();
    await expect(drawer.getByTestId('issue-add-income')).toHaveCount(0);
    await expect(drawer.getByLabel('Client')).toBeDisabled();
    expect(api.last('PUT', new RegExp(`/v1/payments/${paid.id}/client$`))?.body).toEqual({ customerId: customer(0).id });
  });
  await step('Issue the tax invoice/receipt', async () => {
    await drawer.getByLabel('Description').fill('Sale');
    await page.getByTestId('issue-submit').click();
    await expect(drawer).toHaveCount(0);
    expect(issueBodies(api).at(-1)).toMatchObject({ customerId: customer(0).id, fromEntry: { kind: 'received', id: paid.id } });
  });
});

test('Adding a new client from the customer step opens the full Add client form and returns with the client chosen', { tag: '@portal.issuing.customer-first-add-full-form' }, async ({ page, step }) => {
  const { api, paid } = NO_CLIENT('2000.00');
  const drawer = issueDrawer(page);

  await step('Open To issue and choose Choose a client on the Received under No client', async () => {
    await openNoClientRow(page, api, paid.id);
  });
  await step('Type a new name and choose Add client «…»', async () => {
    await drawer.getByLabel('Client').fill('Rami Haddad');
    await drawer.getByRole('option', { name: /Rami Haddad/ }).click();
    await expect(page.getByTestId('issue-client-view')).toBeVisible();
  });
  await step('Fill the form and choose Save and continue', async () => {
    // tax_details_required: a business client is saved with its number
    await page.getByLabel(/VAT file or company number/).fill('516123452');
    await page.getByTestId('issue-client-save').click();
    await expect(page.getByTestId('issue-client-view')).toHaveCount(0);
    await expect(drawer.getByLabel('Client')).toHaveValue('Rami Haddad');
    await expect(drawer.getByTestId('issue-add-to-income')).toBeVisible();
  });
});

test('Skip (private sale) under the threshold issues an invoice-receipt with no client and no allocation line', { tag: '@portal.issuing.customer-first-skip-under' }, async ({ page, step }) => {
  const { api, paid } = NO_CLIENT('2000.00');
  const drawer = issueDrawer(page);

  await step('Open To issue and choose Choose a client on the 2,000 Received under No client', async () => {
    await openNoClientRow(page, api, paid.id);
  });
  await step('Choose Skip (private sale)', async () => {
    // MUT-2594: the client field has focus and its suggestions stay closed, so Skip is in reach
    await expect(drawer.getByLabel('Client')).toBeFocused();
    await expect(drawer.getByRole('listbox')).toHaveCount(0);
    await drawer.getByTestId('issue-skip-customer').click();
    await expect(drawer.getByTestId('issue-private-sale')).toHaveText('Private sale');
    await expect(drawer.getByText('No allocation number will be requested: no client was chosen.')).toHaveCount(0);
  });
  await step('Issue the tax invoice/receipt', async () => {
    await drawer.getByLabel('Description').fill('Sale');
    await page.getByTestId('issue-submit').click();
    await expect(drawer).toHaveCount(0);
    const body = issueBodies(api).at(-1)!;
    expect(body).toMatchObject({ skipCustomer: true, fromEntry: { kind: 'received', id: paid.id } });
    expect(body).not.toHaveProperty('customerId');
  });
});

test('Skip above the allocation threshold shows the approved no-client line and still issues', { tag: '@portal.issuing.customer-first-skip-over' }, async ({ page, step }) => {
  const { api, paid } = NO_CLIENT('10000.00');
  const drawer = issueDrawer(page);

  await step('Open To issue and choose Choose a client on the 10,000 Received under No client', async () => {
    await openNoClientRow(page, api, paid.id);
  });
  await step('Choose Skip (private sale)', async () => {
    await drawer.getByTestId('issue-skip-customer').click();
    await drawer.getByLabel('Description').fill('Sale');
    await expect(drawer.getByText('No allocation number will be requested: no client was chosen.')).toBeVisible();
  });
  await step('Issue the tax invoice/receipt', async () => {
    await page.getByTestId('issue-submit').click();
    await expect(drawer).toHaveCount(0);
    expect(issueBodies(api).at(-1)).toMatchObject({ skipCustomer: true });
  });
});

test('A tax invoice offers no Skip and needs a client; switching to a receipt offers Skip again', { tag: '@portal.issuing.customer-first-no-skip-305' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', clients: 1 });
  const drawer = issueDrawer(page);

  await step('Open Income and choose Issue document', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('issue-open').click();
    await expect(drawer).toBeVisible();
  });
  await step('Choose Tax invoice and Issue with no client', async () => {
    await drawer.getByRole('radio', { name: /^Tax invoice(,|$)/ }).click();
    await expect(drawer.getByTestId('issue-skip-customer')).toHaveCount(0);
    await page.getByTestId('issue-submit').click();
    await expect(drawer.getByText('Choose the client.')).toBeVisible();
    expect(issueBodies(api)).toHaveLength(0);
  });
  await step('Choose Receipt', async () => {
    await drawer.getByRole('radio', { name: /^Receipt/ }).click();
    await expect(drawer.getByTestId('issue-skip-customer')).toBeVisible();
  });
});

test('A new receipt asks for its customer, or Skip, before Issue', { tag: '@portal.issuing.customer-first-new-receipt-asks' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', clients: 1 });
  const drawer = issueDrawer(page);

  await step('Open Income and choose Issue document', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('issue-open').click();
    await expect(drawer).toBeVisible();
  });
  await step('Choose Receipt and fill one line', async () => {
    await drawer.getByRole('radio', { name: /^Receipt/ }).click();
    await drawer.getByLabel('Description').fill('Sale');
    await drawer.getByLabel('Price', { exact: true }).fill('300');
  });
  await step('Choose Issue with no client, then Skip (private sale) and Issue', async () => {
    await page.getByTestId('issue-submit').click();
    await expect(drawer.getByText('Choose the client.')).toBeVisible();
    expect(issueBodies(api)).toHaveLength(0);
    await drawer.getByTestId('issue-skip-customer').click();
    await page.getByTestId('issue-submit').click();
    await expect(drawer).toHaveCount(0);
    expect(issueBodies(api).at(-1)).toMatchObject({ docType: 'RECEIPT', skipCustomer: true });
  });
});

test('To issue lists a Received with no client under No client, with no Issue all; its row opens the customer step', { tag: '@portal.issuing.customer-first-to-issue-no-client' }, async ({ page, step }) => {
  const { api, paid } = NO_CLIENT('2000.00');

  await step('Open Documents › To issue', async () => {
    await api.open(page, toIssue);
    await expect(page.getByTestId('due-group-none')).toBeVisible();
    await expect(page.getByTestId('due-issue-all-none')).toHaveCount(0);
  });
  await step('Choose Choose a client on the row under No client', async () => {
    await page.getByTestId(`due-choose-client-${paid.id}`).click();
    await expect(issueDrawer(page)).toBeVisible();
    await expect(issueDrawer(page).getByTestId('issue-customer-step')).toBeVisible();
    await expect(issueDrawer(page).getByTestId('issue-skip-customer')).toBeVisible();
  });
});

test('When the client was written to the income but the issue is refused, the income keeps the client and the draft stays', { tag: '@portal.issuing.customer-first-link-then-refuse' }, async ({ page, step }) => {
  const paid = payment(57, { customerId: null, amount: '2000.00', receivedOn: daysAgo(1), mine: true });
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    payments: [paid],
    issueRefusal: { status: 409, code: 'CONFLICT', details: { reason: 'DATE_BEFORE_LAST_DOCUMENT' } },
    documentsDue: [{ kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: paid.id, number: paid.number }, customerId: null, amount: '2000.00', date: daysAgo(1), issuable: false, reason: 'NEEDS_CUSTOMER' }],
  });
  const drawer = issueDrawer(page);

  await step('Open To issue, choose Choose a client on the Received under No client, pick Client 1 and Add the client to the income', async () => {
    await openNoClientRow(page, api, paid.id);
    await drawer.getByLabel('Client').fill('Client 1');
    await drawer.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await drawer.getByTestId('issue-add-to-income').click();
    await expect(drawer.getByTestId('issue-add-income')).toHaveCount(0);
  });
  await step('Issue, and the issue is refused', async () => {
    await drawer.getByLabel('Description').fill('Sale');
    await page.getByTestId('issue-submit').click();
    await expect(drawer.getByRole('alert').first()).toBeVisible();
    await expect(drawer.getByLabel('Client')).toHaveValue('Client 1');
    expect(api.last('PUT', new RegExp(`/v1/payments/${paid.id}/client$`))?.body).toEqual({ customerId: customer(0).id });
  });
});

const PRIVATE_SALE = () => {
  const paid = payment(58, { customerId: null, amount: '350.00', receivedOn: daysAgo(1), mine: true });
  return {
    paid,
    api: new FakeApi({
      profiles: [office(OFFICE_A, 'Nour Studio')],
      invoicing: 'ready',
      clients: 1,
      payments: [paid],
      documentsDue: [{ kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: paid.id, number: paid.number }, customerId: null, amount: '350.00', date: daysAgo(1), privateSale: true }],
    }),
  };
};

test('A sale skipped for its customer waits in To issue as Private sale, and Issue all issues it with no client', { tag: '@portal.issuing.customer-first-private-sale-issue-all' }, async ({ page, step }) => {
  const { api } = PRIVATE_SALE();

  await step('Open Documents › To issue', async () => {
    await api.open(page, toIssue);
    await expect(page.getByTestId('due-group-private').getByRole('heading', { level: 3 })).toHaveText('Private sale');
  });
  await step('Choose Issue all on the Private sale group and confirm', async () => {
    await page.getByTestId('due-issue-all-private').click();
    await page.getByRole('button', { name: 'Issue 1' }).click();
    await expect(page.getByText(/issued/)).toBeVisible();
    expect(api.last('POST', /\/v1\/documents-due\/issue$/)?.body).toMatchObject({ customerId: null, privateSale: true });
  });
});

test('Issue on a private sale opens the drawer with Skip already pressed', { tag: '@portal.issuing.customer-first-private-sale-row' }, async ({ page, step }) => {
  const { api, paid } = PRIVATE_SALE();
  const drawer = issueDrawer(page);

  await step('Open Documents › To issue and choose Issue on the row under Private sale', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${paid.id}`).click();
    await expect(drawer.getByTestId('issue-private-sale')).toHaveText('Private sale');
  });
  await step('Issue the tax invoice/receipt', async () => {
    await page.getByTestId('issue-submit').click();
    await expect(drawer).toHaveCount(0);
    const body = issueBodies(api).at(-1)!;
    expect(body).toMatchObject({ skipCustomer: true, fromEntry: { kind: 'received', id: paid.id } });
    expect(body).not.toHaveProperty('customerId');
  });
});


/**
 * MUT-1955 (epic MUT-566, Basel's pick B+C): the currency chosen on the document itself: the pill on the lines and by
 * the total, the lock for an entry's currency, the client's last currency offered. Sprint mode: written, not run yet.
 */
const owedPage = `/p/${OFFICE_A}/owed`;
const currencyWorld = (options: { foreign?: boolean; lastCurrency?: string | null } = {}) =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Northwind Labs'],
    clientCountries: ['IL'],
    clientLastCurrencies: [options.lastCurrency ?? null],
    ...(options.foreign === false ? {} : { foreignCurrency: { rates: { USD: '3.6420', EUR: '3.9012', JOD: '5.1234' }, rateDate: '2026-12-11' } }),
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0043' }, customerId: C1, amount: '4250.00', currency: 'USD', date: daysAgo(1) }],
  });
const startNew = async (api: FakeApi, page: import('@playwright/test').Page) => {
  await api.open(page, owedPage);
  await page.getByTestId('issue-open').click();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await expect(drawer).toBeVisible();
  return drawer;
};
const fillLine = async (drawer: import('@playwright/test').Locator) => {
  await drawer.getByLabel('Client').fill('North');
  await drawer.getByRole('option', { name: /Northwind Labs/ }).click();
  await drawer.getByLabel('Description').fill('Website design');
  await drawer.getByLabel('Price', { exact: true }).fill('5000');
};

test('a new document opens in ILS with the currency pill on the lines and by the total', { tag: '@portal.issuing.currency-default-ils' }, async ({ page, step }) => {
  const api = currencyWorld();
  let drawer!: import('@playwright/test').Locator;
  await step('Open Owed and choose Issue a document', async () => {
    drawer = await startNew(api, page);
  });
  await step('Read the pill on the lines’ head and the one by the total', async () => {
    await expect(drawer.getByTestId('issue-currency-lines')).toHaveValue('ILS');
    await expect(drawer.getByTestId('issue-currency-totals')).toHaveValue('ILS');
    await expect(drawer.getByTestId('issue-shekel')).toHaveCount(0);
  });
  await step('Open the pill’s menu', async () => {
    await expect(drawer.getByTestId('issue-currency-lines').locator('option')).toHaveText(['ILS ₪', 'USD $', 'EUR €', 'JOD']);
  });
});

test('a USD tax invoice with no income first shows the shekel equivalent and issues in USD', { tag: '@portal.issuing.currency-usd-direct' }, async ({ page, step }) => {
  const api = currencyWorld();
  let drawer!: import('@playwright/test').Locator;
  await step('Open Owed and choose Issue a document', async () => {
    drawer = await startNew(api, page);
  });
  await step('Choose the client, type Website design at 5000', async () => {
    await fillLine(drawer);
  });
  await step('Choose USD in the pill', async () => {
    await drawer.getByTestId('issue-currency-lines').selectOption('USD');
    await expect(drawer.getByLabel('Price', { exact: true })).toHaveValue('5000');
    await expect(drawer.getByText('Total (USD)')).toBeVisible();
    await expect(drawer.getByTestId('issue-shekel').getByTestId('rate-row')).toContainText('Official rate 3.6420');
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ currency: 'USD' });
  });
  await step('Issue the tax invoice', async () => {
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-moment')).toContainText('Tax invoice 1 was issued');
    const sent = api.last('POST', /^\/v1\/issued-documents$/)?.body as Record<string, unknown>;
    expect(sent).toMatchObject({ currency: 'USD', docType: 'TAX_INVOICE' });
    expect(sent).not.toHaveProperty('fxRateOverride');
  });
});

test('back to ILS removes the shekel equivalent and keeps the typed numbers', { tag: '@portal.issuing.currency-switch-back' }, async ({ page, step }) => {
  const api = currencyWorld();
  let drawer!: import('@playwright/test').Locator;
  await step('Open Owed and choose Issue a document, choose the client and type Website design at 5000', async () => {
    drawer = await startNew(api, page);
    await fillLine(drawer);
  });
  await step('Choose USD in the pill, then ILS in the pill by the total', async () => {
    await drawer.getByTestId('issue-currency-lines').selectOption('USD');
    await expect(drawer.getByTestId('issue-shekel')).toBeVisible();
    await drawer.getByTestId('issue-currency-totals').selectOption('ILS');
    await expect(drawer.getByTestId('issue-shekel')).toHaveCount(0);
    await expect(drawer.getByLabel('Price', { exact: true })).toHaveValue('5000');
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ currency: 'ILS' });
  });
});

test('a rate typed for USD goes when the currency changes', { tag: '@portal.issuing.currency-usd-own-rate' }, async ({ page, step }) => {
  const api = currencyWorld();
  let drawer!: import('@playwright/test').Locator;
  await step('Open Owed and choose Issue a document, choose the client and type Website design at 5000', async () => {
    drawer = await startNew(api, page);
    await fillLine(drawer);
  });
  await step('Choose USD, choose Change on the rate row, type 3.7 and choose Done', async () => {
    await drawer.getByTestId('issue-currency-lines').selectOption('USD');
    await drawer.getByTestId('rate-change').click();
    const field = page.getByRole('textbox', { name: 'Rate' });
    await field.fill('3.7');
    await page.getByTestId('rate-done').click();
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ currency: 'USD', fxRateOverride: { rate: '3.7' } });
  });
  await step('Choose EUR in the pill', async () => {
    await drawer.getByTestId('issue-currency-lines').selectOption('EUR');
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ currency: 'EUR' });
    expect(issuePreviews(api).at(-1)).not.toHaveProperty('fxRateOverride');
    await expect(drawer.getByTestId('rate-row')).toContainText('Official rate 3.9012');
  });
});

test('issuing for a USD amount to collect keeps its currency; a tap on the lock says why', { tag: '@portal.issuing.currency-from-entry-locked' }, async ({ page, step }) => {
  const api = currencyWorld();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const pill = drawer.getByTestId('issue-currency-lines');
  await step('Open To issue and choose Issue on the 4,250.00 USD owed', async () => {
    await api.open(page, toIssue);
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await expect(pill).toContainText('USD $');
    await expect(pill).toHaveAttribute('data-locked', 'owed');
    await expect(drawer.getByText('Currency of the amount to collect')).toBeVisible();
  });
  await step('Choose the locked USD pill', async () => {
    await pill.click();
    await expect(drawer.getByTestId('issue-currency-locked-tip')).toHaveText('A document keeps the currency of the amount to collect.');
    expect(issuePreviews(api).at(-1)).toMatchObject({ currency: 'USD' });
  });
});

test('a client last billed in USD is offered USD under the client', { tag: '@portal.issuing.currency-offer' }, async ({ page, step }) => {
  const api = currencyWorld({ lastCurrency: 'USD' });
  let drawer!: import('@playwright/test').Locator;
  await step('Open Owed and choose Issue a document', async () => {
    drawer = await startNew(api, page);
  });
  await step('Choose the client last billed in USD', async () => {
    await fillLine(drawer);
    await expect(drawer.getByTestId('issue-currency-offer')).toContainText('Issue in');
    await expect(drawer.getByTestId('issue-currency-offer-take')).toHaveText('USD');
    await expect(drawer.getByTestId('issue-currency-offer-keep')).toHaveText('ILS');
  });
  await step('Choose USD in the offer', async () => {
    await drawer.getByTestId('issue-currency-offer-take').click();
    await expect(drawer.getByTestId('issue-currency-offer')).toHaveCount(0);
    await expect(drawer.getByTestId('issue-currency-lines')).toHaveValue('USD');
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ currency: 'USD' });
  });
});

test('with foreign currencies off there is no currency control anywhere', { tag: '@portal.issuing.currency-gate-off' }, async ({ page, step }) => {
  const api = currencyWorld({ foreign: false });
  await step('Open Owed and choose Issue a document on a profile without foreign currencies', async () => {
    const drawer = await startNew(api, page);
    await fillLine(drawer);
    await expect(drawer.getByTestId('issue-currency-lines')).toHaveCount(0);
    await expect(drawer.getByTestId('issue-currency-totals')).toHaveCount(0);
    await expect.poll(() => issuePreviews(api).at(-1)).toMatchObject({ currency: 'ILS' });
  });
});

/**
 * MUT-1955 follow-up (Basel, 2026-12-19): one locked-currency line per source and a clear error on a price the document's
 * currency cannot hold. Texts come from the portal's own i18n files by key, so the same scenario runs in en, ar and he.
 * Sprint mode: written, not run yet.
 */
type Lang = 'en' | 'ar' | 'he';
const LANGS: readonly Lang[] = ['en', 'ar', 'he'];
const copyOf = (lang: Lang) => {
  const json = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/hosted/i18n', `${lang}.json`), 'utf8')) as Record<string, unknown>;
  return (key: string, vars: Record<string, string> = {}): string => {
    const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], json);
    if (typeof text !== 'string') throw new Error(`missing copy ${lang}:${key}`);
    return Object.entries(vars).reduce((out, [k, v]) => out.replaceAll(`{${k}}`, v), text);
  };
};

test('a price with more decimals than the currency holds is refused on the line, in every language', { tag: '@portal.issuing.currency-price-decimals' }, async ({ page, step }) => {
  for (const lang of LANGS) {
    const copy = copyOf(lang);
    const api = currencyWorld();
    let drawer!: import('@playwright/test').Locator;
    await step(`Open a new document (${lang})`, async () => {
      await api.open(page, owedPage, lang);
      await page.getByTestId('issue-open').click();
      drawer = page.getByRole('dialog');
      await expect(drawer).toBeVisible();
    });
    await step('Choose USD and type 12.345 as the price', async () => {
      await drawer.getByTestId('issue-currency-lines').selectOption('USD');
      await drawer.getByLabel(copy('hosted.issue.price'), { exact: true }).fill('12.345');
      await expect(drawer.getByText(copy('hosted.issue.currency.priceDecimals', { code: 'USD', digits: '2' }))).toBeVisible();
    });
    await step('Edit the price to 12.35', async () => {
      await drawer.getByLabel(copy('hosted.issue.price'), { exact: true }).fill('12.35');
      await expect(drawer.getByText(copy('hosted.issue.currency.priceDecimals', { code: 'USD', digits: '2' }))).toHaveCount(0);
    });
    await step('Choose JOD and type 12.345', async () => {
      await drawer.getByTestId('issue-currency-lines').selectOption('JOD');
      await drawer.getByLabel(copy('hosted.issue.price'), { exact: true }).fill('12.345');
      await expect(drawer.getByText(copy('hosted.issue.currency.priceDecimals', { code: 'JOD', digits: '3' }))).toHaveCount(0);
    });
  }
});

test('issuing for a USD amount to collect shows the owed line and label, in every language', { tag: '@portal.issuing.currency-locked-tip-owed' }, async ({ page, step }) => {
  for (const lang of LANGS) {
    const copy = copyOf(lang);
    const api = currencyWorld();
    const drawer = page.getByRole('dialog');
    await step(`Open To issue and choose Issue on the USD amount to collect (${lang})`, async () => {
      await api.open(page, toIssue, lang);
      await page.getByTestId(`due-issue-${ENTRY}`).click();
      await expect(drawer.getByTestId('issue-currency-lines')).toHaveAttribute('data-locked', 'owed');
      await expect(drawer.getByText(copy('hosted.issue.currency.locked.owed'), { exact: true })).toBeVisible();
    });
    await step('Choose the locked pill', async () => {
      await drawer.getByTestId('issue-currency-lines').click();
      await expect(drawer.getByTestId('issue-currency-locked-tip')).toHaveText(copy('hosted.issue.currency.lockedTip.owed'));
    });
  }
});

// MUT-2829 (ADR-828): the client owes tax invoice 1012 (500.00), and has a payment of 500.00 with its receipt on nothing yet.
const docPath = (n: number) => `/p/${OFFICE_A}/documents/issued/${uid(0xd0, 500 + n)}`;
const moneyWorld = (onDocument: Record<string, unknown> = {}) => {
  const seed = { customerId: C1, customerName: 'Northwind Labs', gross: '500.00', documentDate: daysAgo(20), delivery: 'SENT' as const, to: 'a@b.test' };
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Northwind Labs'],
    issuedDocs: { [OFFICE_A]: [{ ...seed, docType: 'TAX_INVOICE', number: 1012, settlement: 'OPEN', outstanding: '500.00' }, { ...seed, docType: 'TAX_INVOICE_RECEIPT', number: 2007, settlement: 'PAID' }] },
    recordedMoney: {
      free: { invoices: [{ documentId: uid(0xd0, 500), number: 1012, documentDate: daysAgo(20), dueDate: daysAgo(5), outstanding: '500.00', currency: 'ILS' }] },
      onDocument: onDocument as never,
    },
  });
};
const issuedBodies = (api: FakeApi) => api.calls('POST', /^\/v1\/issued-documents$/).map((c) => c.body as Record<string, unknown>);

test('an invoice-receipt beside an owed tax invoice becomes its receipt', { tag: '@portal.issuing.owed-invoice-question' }, async ({ page, step }) => {
  const api = moneyWorld();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await step('Open a tax invoice/receipt, choose Create similar and Issue, while the client owes tax invoice 1012', async () => {
    await api.open(page, docPath(1));
    await page.getByRole('button', { name: /similar/i }).click();
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(drawer.getByRole('heading', { name: 'Is this payment for this invoice?' })).toBeVisible();
    await expect(drawer.getByTestId('owed-invoice-row')).toContainText('1012');
    expect(issuedBodies(api)).toHaveLength(0);
  });
  await step('Choose This invoice', async () => {
    await drawer.getByRole('button', { name: 'This invoice' }).click();
    await expect.poll(() => issuedBodies(api).length).toBe(1);
    expect(issuedBodies(api)[0]).toMatchObject({ docType: 'RECEIPT', appliesToDocumentId: uid(0xd0, 500) });
  });
});

test('a payment that has its receipt goes on the invoice, and comes off again', { tag: '@portal.issuing.same-payment-undo' }, async ({ page, step }) => {
  const api = moneyWorld({ payments: [{ id: uid(0xa0, 7), version: 2, number: 'PAY-7', amount: '500.00', unapplied: '500.00', currency: 'ILS', receivedOn: daysAgo(3), method: 'BANK', receipt: { documentId: uid(0xd0, 502), number: 4 }, samePayment: 'PUT_ON_INVOICE' }] });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await step('Open the owed tax invoice and issue its receipt', async () => {
    await api.open(page, docPath(0));
    await page.getByTestId('issued-receipt').click();
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(drawer.getByRole('heading', { name: 'Already recorded?' })).toBeVisible();
    await expect(drawer.getByTestId('recorded-payment-row')).toContainText('500');
    await expect(drawer.getByTestId('recorded-payment-row')).toContainText('Receipt 4');
  });
  await step('Choose Same payment', async () => {
    await drawer.getByRole('button', { name: 'Same payment' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('payments-on-invoice')).toContainText('500');
    await expect(page.getByTestId('issued-receipt')).toHaveCount(0); // Nothing is owed: no receipt is offered.
    expect(issuedBodies(api)).toHaveLength(0);
  });
  await step('Choose Undo on the invoice', async () => {
    await page.getByTestId('payments-on-invoice').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('payments-on-invoice')).toHaveCount(0);
    await expect(page.getByTestId('issued-outstanding')).toContainText('500');
    await expect(page.getByTestId('issued-receipt')).toBeVisible();
  });
});
