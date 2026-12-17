import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-1883 (ADR-542, layout B): the business's Branding, one record edited in MTB3A. The fake API plays the server's
 * part (GET|PUT /v1/business-brand, the issuer routes, the issued document's snapshot); the rules are the server's own
 * tests'. Written with the build, not run yet (the QA run is against a preview build).
 */
const brandPath = `/p/${OFFICE_A}/profiles/${OFFICE_A}/brand`;
const world = (invoicing: 'ready' | 'ready-no-contact' = 'ready') => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing, clients: 1, clientNames: ['Sami Khoury'] });

test('An owner changes the phone and the footer; the letterhead and the next document show them', { tag: '@portal.brand.brand-edit' }, async ({ page, step }) => {
  const api = world();
  const brand = page.getByTestId('brand-section');
  const tabs = brand.getByRole('navigation', { name: 'Branding' });

  await step("As the owner of a business that issues, open the profile's Branding", async () => {
    await api.open(page, brandPath);
    await expect(page.getByRole('heading', { name: 'Branding' })).toBeVisible();
    await expect(tabs.getByRole('link')).toHaveText(['Identity', 'Documents', 'Mail', 'Invoicing']);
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
    await tabs.getByRole('link', { name: 'Invoicing' }).click();
    const letterhead = brand.getByTestId('letterhead');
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
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice');
    expect(api.issuedIssuerOf(OFFICE_A)).toMatchObject({ phone: '04-6111111', footerNote: 'Paid with thanks' });
  });
});

test('A tab with an essential missing carries a dot until it is filled', { tag: '@portal.brand.tabs-missing-dot' }, async ({ page, step }) => {
  const api = world('ready-no-contact');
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
