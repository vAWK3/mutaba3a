import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-1948 (Basel picked option B, 2026-12-14): Business details reads first and edits one group at a time. The profile
 * page's Business details section is the same form as the drawer. Over the in-memory identity stub (qa/support/identityStub.ts);
 * the address is the profile's (ONE_BUSINESS_IDENTITY, MUT-1964).
 */
const SAFA = '66666666-6666-4666-8666-666666666666';
const businessPath = `/p/${SAFA}/profiles/${SAFA}/details`;
const pane = (page: import('@playwright/test').Page) => page.locator('section.hp-settings-pane');

const apiOf = (identity: ConstructorParameters<typeof FakeApi>[0]['identity'], extra: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) =>
  new FakeApi({ profiles: [office(SAFA, 'Safa Garage')], identity, oneBusinessIdentity: true, invoicing: true, ...extra });

test('Business details reads as groups; a licensed dealer is filled in one group at a time and the values read back', { tag: '@portal.business-details.business-details-layout' }, async ({ page, step }) => {
  const api = apiOf({ [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', idNumber: '123456782', version: 3 } });
  const details = pane(page);

  await step('Open Business details on desktop', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await api.open(page, businessPath);
    await expect(details.getByRole('heading', { name: 'Name' })).toBeVisible();
    await expect(details.getByRole('heading', { name: 'Numbers' })).toBeVisible();
    await expect(details.getByText('Safa Garage Ltd')).toBeVisible();
    await expect(details.getByText('•••••6782')).toBeVisible();
    // Only the Address group (the one gap) is a form, with no Edit on it; no Save before something changes (MUT-2669).
    await expect(details.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expect(details.getByRole('button', { name: 'Edit Address' })).toHaveCount(0);
  });
  await step('The address group opens by itself; fill street and city and save', async () => {
    await details.getByLabel('Street and number').fill('Main St 1');
    await details.getByLabel('City').fill('Nazareth');
    await details.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('PATCH', new RegExp(`^/v1/profiles/${SAFA}$`)).length).toBe(1);
    expect(api.last('PATCH', new RegExp(`^/v1/profiles/${SAFA}$`))?.body).toEqual({ address: { line1: 'Main St 1', city: 'Nazareth', country: 'IL' } });
  });
  await step('Edit Business type: the type is one menu row', async () => {
    await details.getByRole('button', { name: 'Edit Business type' }).click();
    const type = details.getByRole('combobox', { name: 'Business type' });
    await expect(type).toHaveValue('LICENSED');
    await expect(details.getByRole('radio', { name: /Regular/ })).toBeChecked();
  });
  await step('Change the type, Cancel and read the values back', async () => {
    await details.getByRole('combobox', { name: 'Business type' }).selectOption('COMPANY');
    await details.getByRole('button', { name: 'Cancel' }).click();
    await expect(details.getByText('Main St 1')).toBeVisible();
    await expect(details.getByText('Nazareth')).toBeVisible();
  });
});

test('Switching the business type redraws the numbers in place and keeps what was typed', { tag: '@portal.business-details.business-details-type-switch' }, async ({ page, step }) => {
  const api = apiOf({ [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', withholdingFileNumber: '912345678', version: 3 } }, { addresses: { [SAFA]: { line1: 'Main St 1', city: 'Nazareth' } } });
  const details = pane(page);

  await step('Numbers opens by itself (no ID number yet); type the ID number', async () => {
    await api.open(page, businessPath);
    await expect(details.getByRole('button', { name: 'Edit Numbers' })).toHaveCount(0);
    await details.getByLabel('ID number (ת.ז.)').fill('123456782');
  });
  await step('Switch to Company: the company number appears in place, the track hides', async () => {
    await details.getByRole('button', { name: 'Edit Business type' }).click();
    await details.getByRole('combobox', { name: 'Business type' }).selectOption('COMPANY');
    await expect(details.getByLabel('Company number (ח.פ.)')).toBeVisible();
    await expect(details.getByLabel('ID number (ת.ז.)')).toHaveCount(0);
    await expect(details.getByRole('radio', { name: /Regular/ })).toHaveCount(0);
  });
  await step('Switch back: the ID typed earlier is still there', async () => {
    await details.getByRole('combobox', { name: 'Business type' }).selectOption('LICENSED');
    await expect(details.getByLabel('ID number (ת.ז.)')).toHaveValue('123456782');
  });
});

test('A profile with no number and no city shows one summary; filling the number takes it out', { tag: '@portal.business-details.business-details-missing-summary' }, async ({ page, step }) => {
  const api = apiOf({ [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', version: 3 } });
  const summary = pane(page).getByTestId('identity-summary');

  await step('Open Business details of a profile with no ID number and no address', async () => {
    await api.open(page, businessPath);
    await expect(summary).toHaveText('To issue documents, add: ID number (ת.ז.) · Address');
  });
  await step('Fill the ID number: it leaves the summary', async () => {
    await pane(page).getByLabel('ID number (ת.ז.)').fill('123456782');
    await expect(summary).toHaveText('To issue documents, add: Address');
  });
});

test('Business details at 375 px has no horizontal scroll and every control is reachable', { tag: '@portal.business-details.business-details-narrow' }, async ({ page, step }) => {
  const api = apiOf({ [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', version: 3 } });

  await step('Open Business details at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 700 });
    await api.open(page, businessPath);
    await expect(pane(page).getByLabel('Street and number')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Business details at 375 px');
  });
  await step('Open the type: the choices and the Tax Authority links stay inside the screen', async () => {
    await pane(page).getByRole('button', { name: 'Edit Business type' }).click();
    await expect(pane(page).getByRole('link', { name: /Regular/ })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Business details, type open at 375 px');
  });
});

test('The income-tax track has no explainer line; each choice links to the Tax Authority’s page in a new tab', { tag: '@portal.business-details.business-details-track-links' }, async ({ page, step }) => {
  const api = apiOf({ [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', version: 3 } });
  const details = pane(page);

  await step('Edit Business type', async () => {
    await api.open(page, businessPath);
    await details.getByRole('button', { name: 'Edit Business type' }).click();
    await expect(details.getByText('full annual report')).toHaveCount(0);
  });
  await step('Each track has an (i) link to gov.il that opens in a new tab', async () => {
    for (const name of [/Regular/, /Small business/]) {
      const link = details.getByRole('link', { name });
      await expect(link).toHaveAttribute('href', /^https:\/\/www\.gov\.il\//);
      await expect(link).toHaveAttribute('target', '_blank');
    }
  });
});
