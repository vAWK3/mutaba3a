import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, type StubIssuedSeed } from '../../support/portalApi';

/** MUT-2799, MUT-2800: allocation numbers added after issuing, and the Copy / Certified copy choice. */
const DAY = '2026-12-30T09:00:00+02:00';
const LIST = `/p/${OFFICE_A}/owed?view=documents`;
const GIVEN = '2026-12-28T09:00:00+02:00';
const lacking = { customerTaxId: '514244511' };

const DOCS: StubIssuedSeed[] = [
  { docType: 'TAX_INVOICE', number: 1204, customerId: customer(0).id, customerName: 'Client 1', gross: '3776.00', documentDate: '2026-12-28', settlement: 'OPEN' },
  { docType: 'TAX_INVOICE', number: 1203, customerId: customer(1).id, customerName: 'Client 2', gross: '9263.00', documentDate: '2026-12-22', settlement: 'OPEN', allocationMissing: lacking, originalGivenAt: GIVEN },
  { docType: 'TAX_INVOICE', number: 1198, customerId: customer(2).id, customerName: 'Client 3', gross: '14514.00', documentDate: '2026-12-09', settlement: 'OPEN', allocationMissing: lacking, originalGivenAt: GIVEN },
];

const world = () =>
  new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 3, today: '2026-12-30', invoicing: 'ready', issuedDocs: { [OFFICE_A]: DOCS }, documentFeatures: { send: true } });

/** A document not sent yet leads with Send; its Download is under Actions. */
const inActions = async (page: Page, name: string) => {
  await page.getByTestId('issued-bar').getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
};

test('the documents without an allocation number are listed, and Add number records one', { tag: '@portal.allocation-copies.add-number' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);
  const rows = page.getByTestId('allocation-row');
  const add = async () => {
    await rows.first().getByTestId('allocation-add').click();
    await page.getByTestId('allocation-input').fill('123456789');
    // Enter, not a press on Save: the drawer is still sliding in, and a press on a moving button can miss.
    await page.getByTestId('allocation-input').press('Enter');
  };

  await step('Open Income on a profile with two documents that still need an allocation number', async () => {
    await api.open(page, LIST);
    await expect(page.getByTestId('income-filter-no-number')).toContainText('2');
    await expect(page.getByTestId('income-row-no-number')).toHaveCount(2);
  });

  await step('Turn on No allocation number', async () => {
    await page.getByTestId('income-filter-no-number').click();
    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId('allocation-missing-list')).toContainText('Amount before VAT');
  });

  await step('Choose Add number on one, type nine digits and save', async () => {
    await add();
    await expect(page.getByText('Saved')).toBeVisible();
    await expect(rows).toHaveCount(1);
  });

  await step('Do the same for the other', async () => {
    await add();
    await expect(page.getByTestId('allocation-complete')).toContainText('Allocation numbers complete');
  });
});

test('before a download the documents without a number are named, and Download anyway goes on', { tag: '@portal.allocation-copies.notice' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);

  await step('Open Income and tick three documents, two without a number', async () => {
    await api.open(page, LIST);
    await expect(page.getByTestId('income-pick')).toHaveCount(3);
    for (const box of await page.getByTestId('income-pick').all()) await box.click();
  });

  await step('Choose Download', async () => {
    await page.getByTestId('issued-download').click();
    await page.getByTestId('copy-choice-copy').click();
    await expect(page.getByText('No allocation number · 2 of 3')).toBeVisible();
    await expect(page.getByTestId('allocation-add')).toHaveCount(2);
  });

  await step('Choose Download anyway', async () => {
    const download = page.waitForEvent('download');
    await page.getByTestId('allocation-anyway').click();
    expect((await download).suggestedFilename()).toContain('.zip');
  });
});

test('a document whose original went out asks Copy or Certified copy', { tag: '@portal.allocation-copies.copy-choice' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);

  await step('Open a document whose original went out', async () => {
    await api.open(page, LIST);
    await page.getByTestId('income-row').filter({ hasText: '1203' }).getByRole('button').first().click();
  });

  await step('Choose Download under Actions', async () => {
    await inActions(page, 'Download');
    await expect(page.getByTestId('copy-choice')).toContainText('Original given');
  });

  await step('Choose Certified copy', async () => {
    await page.getByTestId('copy-choice-certified').click();
    await expect(page.getByText('No allocation number · 1 of 1')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByTestId('allocation-anyway').click();
    await download;
  });
});

test('a document never produced gives the original, asking nothing', { tag: '@portal.allocation-copies.original-first' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);

  await step('Open a document that was never downloaded or sent', async () => {
    await api.open(page, LIST);
    await page.getByTestId('income-row').filter({ hasText: '1204' }).getByRole('button').first().click();
  });

  await step('Choose Download the original under Actions', async () => {
    const download = page.waitForEvent('download');
    await inActions(page, 'Download the original');
    await download;
    await expect(page.getByTestId('copy-choice')).toHaveCount(0);
  });
});
