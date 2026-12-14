import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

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
