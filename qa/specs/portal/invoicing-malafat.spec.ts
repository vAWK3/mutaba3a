import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, type StubProfile } from '../../support/portal';
import { FakeApi, project } from '../../support/portalApi';

/**
 * MUT-727 (epic MUT-713, ADR-513): a firm Malafat manages issues documents (MALAFAT_FIRM_ISSUING on). Partners and
 * Bookkeepers issue, Submitters never; the setup is read-only here and what is missing is fixed in Malafat.
 * MUT-1883 (ADR-542): the firm's branding and Business details are MTB3A's: the name and address are completed here, by
 * every role; the invoicing items stay Malafat's. A Bookkeeper reads the Branding page.
 */
const firmAs = (role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER'): StubProfile => ({ id: OFFICE_A, name: 'Haddad & Partners', type: 'BUSINESS', owned: role === 'OWNER', writerOfRecord: null, firm: true, role, managedInMalafat: true });
const C1 = customer(0).id;
const seeded = (role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER', missing: Array<'address' | 'numbering'> = []) =>
  new FakeApi({ profiles: [firmAs(role)], clients: 2, projects: [project(1, C1, 'Estate of Haddad')], invoicing: 'ready', malafatIssuing: { missing }, identity: { [OFFICE_A]: {} } });
const setupPath = `/p/${OFFICE_A}/profiles/${OFFICE_A}/invoicing`;
const MALAFAT = 'https://haddad.malafat.app/**';

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

test("A Partner reads the managed setup and completes a missing address in MTB3A's Business details", { tag: '@portal.invoicing-malafat.setup-fix' }, async ({ page, step }) => {
  const api = seeded('OWNER', ['address']);
  let malafatOpened = false;
  await page.context().route(MALAFAT, (route) => {
    malafatOpened = true;
    return route.fulfill({ contentType: 'text/html', body: 'Malafat' });
  });
  await step("As a Partner of a Malafat firm whose address is missing, open the profile's Invoicing", async () => {
    await api.open(page, setupPath);
    const setup = page.getByTestId('malafat-invoicing');
    await expect(setup).toContainText('Managed in Malafat');
    await expect(page.getByTestId('malafat-missing-count')).toHaveText('1 missing');
    await expect(page.getByTestId('malafat-missing-address')).toBeVisible();
    await expect(page.getByTestId('malafat-fix-address')).toHaveText('Complete');
    await expect(page.getByTestId('malafat-fix-address')).not.toHaveAttribute('target', '_blank');
    await expect(setup.getByRole('textbox')).toHaveCount(0);
  });
  await step('Press Complete beside the address', async () => {
    await page.getByTestId('malafat-fix-address').click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}/business$`));
    await expect(page.getByLabel('Legal name')).toBeVisible();
    expect(page.context().pages()).toHaveLength(1);
    expect(malafatOpened).toBe(false);
  });
});

test('A Partner issues a free-standing document by choosing the client and the matter', { tag: '@portal.invoicing-malafat.issue-free-standing' }, async ({ page, step }) => {
  const api = seeded('OWNER');
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await step('As a Partner of a ready Malafat firm, open Documents › Issue a document', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await expect(drawer.getByLabel('Matter')).toBeVisible();
  });
  await step('Choose the client and try to issue without a matter', async () => {
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByLabel('Description').fill('Opinion');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('500');
    await page.getByTestId('issue-submit').click();
    await expect(drawer.getByText('Choose the matter.')).toBeVisible();
  });
  await step('Choose the matter and issue the tax invoice', async () => {
    await drawer.getByLabel('Matter').fill('Estate');
    await page.getByRole('listbox').getByRole('option', { name: /Estate of Haddad/ }).click();
    await page.getByTestId('issue-submit').click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice');
  });
});

test('The issue drawer names what Malafat lacks and keeps the form usable', { tag: '@portal.invoicing-malafat.drawer-missing' }, async ({ page, step }) => {
  const api = seeded('OWNER', ['numbering']);
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await step('As a Partner of a Malafat firm whose numbering is missing, open Documents › Issue a document', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await expect(drawer.getByTestId('malafat-missing')).toContainText('Missing in Malafat');
    await expect(drawer.getByTestId('malafat-missing-numbering')).toBeVisible();
    await expect(drawer.getByTestId('malafat-fix-numbering').first()).toBeVisible();
  });
  await step('Type a line description', async () => {
    await drawer.getByLabel('Description').fill('Opinion');
    await expect(drawer.getByLabel('Description')).toHaveValue('Opinion');
    await expect(page.getByTestId('issue-submit')).toHaveCount(0);
  });
});

test('A Bookkeeper sees what Malafat lacks and who completes it, with no Malafat link', { tag: '@portal.invoicing-malafat.bookkeeper-missing' }, async ({ page, step }) => {
  const api = seeded('BOOKKEEPER', ['numbering']);
  await step("As a Bookkeeper of a Malafat firm whose numbering is missing, open the profile's Invoicing", async () => {
    await api.open(page, setupPath);
    await expect(page.getByTestId('malafat-missing-numbering')).toBeVisible();
    await expect(page.getByTestId('malafat-missing')).toContainText('A partner completes this in Malafat.');
    await expect(page.getByTestId('malafat-fix-numbering')).toHaveCount(0);
  });
  await step('Open Documents › Issue a document', async () => {
    await page.goto(`/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(drawer.getByTestId('malafat-missing')).toContainText('A partner completes this in Malafat.');
    await expect(drawer.getByTestId('malafat-fix-numbering')).toHaveCount(0);
  });
});

test("A Bookkeeper reads the firm's Branding and can change nothing", { tag: '@portal.invoicing-malafat.bookkeeper-readonly' }, async ({ page, step }) => {
  const api = seeded('BOOKKEEPER');
  const brand = page.getByTestId('brand-section');
  await step("As a Bookkeeper of a Malafat firm, open the profile's Branding", async () => {
    await api.open(page, `/p/${OFFICE_A}/profiles/${OFFICE_A}/brand`);
    await expect(brand.getByTestId('brand-read-only')).toHaveText('Only an owner can edit');
    await expect(brand.getByLabel('Phone')).toBeDisabled();
    // The colour became swatches plus Other colour (branding record, MUT-1883): every one is read-only.
    const colour = brand.getByRole('group', { name: 'Brand colour' });
    await expect(colour.getByRole('button')).not.toHaveCount(0);
    for (const swatch of await colour.getByRole('button').all()) await expect(swatch).toBeDisabled();
    await expect(colour.getByRole('textbox', { name: 'Other colour' })).toBeDisabled();
    await expect(brand.getByTestId('brand-save')).toBeDisabled();
  });
  await step('Open the Documents and Mail tabs', async () => {
    const tabs = brand.getByRole('navigation', { name: 'Branding' });
    await tabs.getByRole('link', { name: 'Documents' }).click();
    await expect(brand.getByLabel('Disclaimer')).toBeDisabled();
    await expect(brand.getByTestId('brand-save')).toBeDisabled();
    await tabs.getByRole('link', { name: 'Mail' }).click();
    await expect(brand.getByLabel('Replies go to')).toBeDisabled();
    await expect(brand.getByTestId('brand-save')).toBeDisabled();
    expect(api.calls('PUT', '/v1/business-brand')).toHaveLength(0);
  });
});

test('A Submitter has no documents and no issue action', { tag: '@portal.invoicing-malafat.submitter-none' }, async ({ page, step }) => {
  const api = seeded('SUBMITTER');
  await step('As a Submitter of a Malafat firm, open Documents by its address', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/expenses$`));
    await expect(page.getByTestId('issue-open')).toHaveCount(0);
  });
});
