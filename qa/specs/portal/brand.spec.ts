import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { type FakeApiSeed, FakeApi } from '../../support/portalApi';

/**
 * MUT-1883 (ADR-542, layout B): the business's Branding, one record edited in MTB3A. The fake API plays the server's
 * part (GET|PUT /v1/business-brand, the issuer routes, the issued document's snapshot); the rules are the server's own
 * tests'. Written with the build, not run yet (the QA run is against a preview build).
 */
const brandPath = `/p/${OFFICE_A}/profiles/${OFFICE_A}/brand`;
const world = (invoicing: 'ready' | 'ready-no-contact' = 'ready', more: Partial<FakeApiSeed> = {}) => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing, clients: 1, clientNames: ['Sami Khoury'], extraFeatures: ['core_invoicing'], ...more });
/** MUT-1964 (on in production): the name, number and address are the business's own, so a contacts save leaves them out. */
const ONE_IDENTITY = { oneBusinessIdentity: true, identity: { [OFFICE_A]: { legalName: 'Nour Studio Ltd.', businessType: 'COMPANY' as const, companyNumber: '516123452' } }, addresses: { [OFFICE_A]: { line1: '12 Hermon St', city: 'Nazareth' } } };

test('An owner changes the phone and the footer; the letterhead and the next document show them', { tag: '@portal.brand.brand-edit' }, async ({ page, step }) => {
  const api = world('ready', ONE_IDENTITY);
  const brand = page.getByTestId('brand-section');
  const tabs = brand.getByRole('navigation', { name: 'Branding' });

  await step("As the owner of a business that issues, open the profile's Branding", async () => {
    await api.open(page, brandPath);
    await expect(brand).toBeVisible();
    await expect(tabs.getByRole('link')).toHaveText(['Identity', 'Documents', 'Mail']);
    await expect(tabs.getByRole('link', { name: 'Identity' })).toHaveAttribute('aria-current', 'page');
  });

  await step('Change the phone and press Save', async () => {
    await brand.getByLabel('Phone').fill('04-6111111');
    await brand.getByTestId('brand-save').click();
    await expect(page.getByTestId('toast-live')).toHaveText('Saved');
    expect(api.last('PUT', '/v1/issuer')?.body).toMatchObject({ phone: '04-6111111' });
  });

  await step('Open Documents, change the footer and press Save', async () => {
    await tabs.getByRole('link', { name: 'Documents' }).click();
    await expect(page).toHaveURL(/tab=documents/);
    await brand.getByLabel('Footer note').fill('Paid with thanks');
    await brand.getByTestId('brand-save').click();
    await expect(page.getByTestId('toast-live')).toHaveText('Saved');
    expect(api.last('PUT', '/v1/issuer/defaults')?.body).toMatchObject({ footerNote: 'Paid with thanks', defaultLanguage: 'he', pricesIncludeVat: false });
  });

  await step('Open Invoicing', async () => {
    // MUT-2553: Invoicing is its own section of the profile's page
    await page.getByTestId('profile-page').getByRole('link', { name: /^Invoicing/ }).click();
    const letterhead = page.getByTestId('letterhead');
    await expect(letterhead).toContainText('04-6111111');
    await expect(letterhead).toContainText('Paid with thanks');
  });

  await step('Issue a tax invoice from Documents', async () => {
    await page.goto(`/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByLabel('Client').fill('Sami');
    await page.getByRole('listbox').getByRole('option', { name: /Sami Khoury/ }).click();
    await drawer.getByLabel('Description').fill('Brand design');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('500');
    await page.getByTestId('issue-submit').click();
    // the price list offers to keep a typed line before it shows the document
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice');
    expect(api.issuedIssuerOf(OFFICE_A)).toMatchObject({ phone: '04-6111111', footerNote: 'Paid with thanks' });
  });
});

test('A tab with an essential missing carries a dot until it is filled', { tag: '@portal.brand.tabs-missing-dot' }, async ({ page, step }) => {
  const api = world('ready-no-contact', ONE_IDENTITY);
  const brand = page.getByTestId('brand-section');
  const tabs = brand.getByRole('navigation', { name: 'Branding' });

  await step("As the owner of a business with no phone or email, open the profile's Branding", async () => {
    await api.open(page, brandPath);
    await expect(tabs.getByRole('link', { name: /Identity/ }).getByRole('img', { name: 'Something is missing' })).toBeVisible();
    await expect(tabs.getByRole('img', { name: 'Something is missing' })).toHaveCount(1);
    await expect(brand.getByTestId('brand-next')).toHaveText('Next: Logo');
  });

  await step('Type an email and press Save', async () => {
    await brand.getByLabel('Email').fill('office@nour.studio');
    await brand.getByTestId('brand-save').click();
    await expect(page.getByTestId('toast-live')).toHaveText('Saved');
    await expect(tabs.getByRole('img', { name: 'Something is missing' })).toHaveCount(0);
  });
});

test('A new business with no number saves its contacts and colour, and the invoicing details start from them', { tag: '@portal.brand.contacts-before-number' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: true, oneBusinessIdentity: true, extraFeatures: ['core_invoicing'] });
  const brand = page.getByTestId('brand-section');

  await step("As the owner of a new business with no legal name or number, open the profile's Branding", async () => {
    await api.open(page, brandPath);
    await expect(brand.getByRole('img', { name: 'Something is missing' })).toBeVisible();
  });

  await step('Type a phone and an email, choose a colour and press Save', async () => {
    await brand.getByLabel('Phone').fill('04-6111111');
    await brand.getByLabel('Email').fill('office@nour.studio');
    await brand.getByTestId('brand-colour-green').click();
    await brand.getByTestId('brand-save').click();
    await expect(page.getByTestId('toast-live')).toHaveText('Saved');
    await expect(brand.getByTestId('brand-save-error')).toHaveCount(0);
  });

  await step('Reload the page', async () => {
    await page.reload();
    await expect(brand.getByLabel('Phone')).toHaveValue('04-6111111');
    await expect(brand.getByLabel('Email')).toHaveValue('office@nour.studio');
    await expect(brand.getByTestId('brand-colour-green')).toHaveAttribute('aria-pressed', 'true');
  });

  await step('Open Invoicing', async () => {
    await page.getByTestId('profile-page').getByRole('link', { name: /^Invoicing/ }).click();
    await page.getByRole('button', { name: /begin|start/i }).click();
    await expect(page.getByLabel('Phone')).toHaveValue('04-6111111');
    await expect(page.getByLabel('Email')).toHaveValue('office@nour.studio');
  });
});

/**
 * MUT-2107 (epic MUT-2105, layout A): Page and font, a drawer from a Documents row with the real PDF beside the controls.
 * The fake API answers `pageLayoutBounds`, the saved layout and `X-Page-Count` (2 while the draft's line spacing is 1.9 or more).
 */
const documentsPath = `${brandPath}?tab=documents`;
const layoutWorld = (seed: { customised?: boolean; conflictOnSave?: boolean } = {}, owned = true) =>
  new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), ...(owned ? {} : { owned: false, firm: true, role: 'BOOKKEEPER', managedInMalafat: true, writerOfRecord: null }) }], invoicing: 'ready', documentLook: true, extraFeatures: ['page_layout'], pageLayout: seed });
const drawerOf = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Page and font' });

test('An owner sets the page and font in the drawer and saves it', { tag: '@portal.brand.page-layout-edit' }, async ({ page, step }) => {
  const api = layoutWorld();
  const drawer = drawerOf(page);

  await step('As the owner of a never-customised business, open Branding › Documents › Page and font', async () => {
    await api.open(page, documentsPath);
    await expect(page.getByRole('button', { name: /Page and font/ })).toContainText('Default');
    await page.getByRole('button', { name: /Page and font/ }).click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('radio', { name: /IBM Plex/ })).toHaveCount(2);
    await expect(drawer.getByRole('radio', { name: /IBM Plex/ }).first()).toBeChecked();
    await expect(drawer.getByRole('button', { name: 'Reset' })).toHaveCount(0);
  });

  await step('Type Top 0.5 and press Enter', async () => {
    const top = drawer.getByLabel('Top margin, cm');
    await top.fill('0.5');
    await top.press('Enter');
    await expect(top).toHaveValue('0.9');
    await expect(drawer.getByText('From 0.9 to 5 cm')).toBeVisible();
  });

  await step('Set Top 4.5, Text size 11 and Heading size Formal', async () => {
    const top = drawer.getByLabel('Top margin, cm');
    await top.fill('4.5');
    await top.press('Enter');
    await drawer.getByLabel('Text size', { exact: true }).fill('11');
    await drawer.getByLabel('Text size', { exact: true }).press('Enter');
    await drawer.getByRole('radio', { name: 'Formal' }).click();
    await expect.poll(() => api.last('POST', '/v1/issuing/letterhead/preview/pdf')?.body).toMatchObject({ pageLayout: { marginTop: 4.5, baseFontSize: 11, headingScale: 'FORMAL' } });
  });

  await step('Set Line spacing 2.0, then 1.4', async () => {
    const spacing = drawer.getByLabel('Line spacing', { exact: true });
    await spacing.fill('2');
    await spacing.press('Enter');
    await expect(drawer.getByTestId('page-count-chip')).toHaveText('2 pages');
    await spacing.fill('1.4');
    await spacing.press('Enter');
    await expect(drawer.getByTestId('page-count-chip')).toHaveCount(0);
  });

  await step('Press Save', async () => {
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText('Saved');
    await expect(page.getByRole('button', { name: /Page and font/ })).toContainText('A4 · IBM Plex 11 · Formal');
    expect(api.last('PUT', '/v1/business-brand')?.body).toMatchObject({ pageLayout: { marginTop: 4.5, baseFontSize: 11, lineHeight: 1.4, headingScale: 'FORMAL', bodyFont: 'Plex' } });
  });
});

test('An owner resets the page and font, undoes it, and keeps a draft through a close', { tag: '@portal.brand.page-layout-reset' }, async ({ page, step }) => {
  const api = layoutWorld({ customised: true });
  const drawer = drawerOf(page);
  const row = page.getByRole('button', { name: /Page and font/ });

  await step('As the owner of a customised business, open the drawer and press Reset', async () => {
    await api.open(page, documentsPath);
    await expect(row).toContainText('A4 · Frank Ruhl 10.5 · Formal');
    await row.click();
    await drawer.getByRole('button', { name: 'Reset' }).click();
    await expect(drawer.getByLabel('Text size', { exact: true })).toHaveValue('9.5');
    await expect(drawer.getByRole('button', { name: 'Reset' })).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/Back to default/);
    expect(api.last('PUT', '/v1/business-brand')?.body).toMatchObject({ pageLayout: null });
  });

  await step('Press Undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(row).toContainText('A4 · Frank Ruhl 10.5 · Formal');
  });

  await step('Open the drawer, change Text size and press the close button, then open it again', async () => {
    await row.click();
    await drawer.getByLabel('Text size', { exact: true }).fill('12');
    await drawer.getByLabel('Text size', { exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Close' }).click();
    await row.click();
    await expect(drawer.getByLabel('Text size', { exact: true })).toHaveValue('12');
    await expect(drawer.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  await step('Press Cancel and open it again', async () => {
    await drawer.getByRole('button', { name: 'Cancel' }).click();
    await row.click();
    await expect(drawer.getByLabel('Text size', { exact: true })).toHaveValue('10.5');
  });
});

test('A Bookkeeper reads the page and font and cannot change it', { tag: '@portal.brand.page-layout-readonly' }, async ({ page, step }) => {
  const api = layoutWorld({ customised: true }, false);
  await step('As a Bookkeeper, open the Page and font row', async () => {
    await api.open(page, documentsPath);
    await page.getByRole('button', { name: /Page and font/ }).click();
    const drawer = drawerOf(page);
    await expect(drawer.getByText('Only an owner can edit')).toBeVisible();
    await expect(drawer.getByTestId('letterhead-preview')).toBeVisible();
    await expect(drawer.getByRole('button', { name: /^(Reset|Cancel|Save)$/ })).toHaveCount(0);
    await expect(drawer.getByRole('textbox')).toHaveCount(0);
  });
});

test('A save that meets someone else’s change keeps the draft', { tag: '@portal.brand.page-layout-conflict' }, async ({ page, step }) => {
  const api = layoutWorld({ customised: true, conflictOnSave: true });
  const drawer = drawerOf(page);
  const bottom = drawer.getByLabel('Bottom margin, cm');

  await step('As the owner, open the drawer and change Bottom to 3.0, then press Save (the server answers 409)', async () => {
    await api.open(page, documentsPath);
    await page.getByRole('button', { name: /Page and font/ }).click();
    await bottom.fill('3');
    await bottom.press('Enter');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Someone else saved changes just now.')).toBeVisible();
    await expect(bottom).toHaveValue('3');
  });

  await step('Press Save mine', async () => {
    await drawer.getByRole('button', { name: 'Save mine' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText('Saved');
    await expect(drawer).toHaveCount(0);
  });

  await step('Repeat the conflict and press Show saved', async () => {
    const again = layoutWorld({ customised: true, conflictOnSave: true });
    await again.open(page, documentsPath);
    await page.getByRole('button', { name: /Page and font/ }).click();
    await bottom.fill('3');
    await bottom.press('Enter');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await drawer.getByRole('button', { name: 'Show saved' }).click();
    await expect(bottom).toHaveValue('2.5');
  });
});
