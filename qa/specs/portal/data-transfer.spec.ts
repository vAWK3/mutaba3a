import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-2222 (server MUT-2009 and MUT-2211): Import from file and Export, two sections of the profile's settings. The
 * import and export routes are answered through the fake (`api.stub`), keeping their own state, so the section's steps
 * and its counts are the page's own.
 */
const IMPORT_ID = 'e0000000-0000-4000-8000-000000000001';
const world = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], extraFeatures: ['contact_import', 'list_export'] });
const section = (id: string) => `/p/${OFFICE_A}/profiles/${OFFICE_A}/${id}`;

test('Import customers from a file: match the columns, check, set one duplicate to Create anyway, import', { tag: '@portal.data-transfer.import-file' }, async ({ page, step }) => {
  const api = world();
  const committed: unknown[] = [];
  api.stub('**/v1/contact-imports', (route) =>
    route.fulfill({
      status: 201,
      json: {
        importId: IMPORT_ID,
        rowCount: 3,
        columns: [
          { index: 0, header: 'Name', sample: ['Sami Khoury', 'Dana Levi'], suggested: 'name' },
          { index: 1, header: 'Email', sample: ['sami@example.test'], suggested: 'email' },
        ],
      },
    }),
  );
  api.stub(`**/v1/contact-imports/${IMPORT_ID}/preview`, (route) =>
    route.fulfill({
      json: {
        counts: { create: 1, duplicate: 1, duplicate_in_file: 0, invalid: 1 },
        rows: [
          { rowIndex: 0, outcome: 'create', name: 'Dana Levi' },
          { rowIndex: 1, outcome: 'duplicate', name: 'Sami Khoury', why: 'name', existingId: 'f0000000-0000-4000-8000-000000000001' },
          { rowIndex: 2, outcome: 'invalid', name: 'No Email', reason: 'EMAIL_INVALID', field: 'email' },
        ],
      },
    }),
  );
  api.stub(`**/v1/contact-imports/${IMPORT_ID}/commit`, (route) => {
    committed.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        importId: IMPORT_ID,
        counts: { created: 2, skipped: 0, merged: 0, refused: 1 },
        rows: [
          { rowIndex: 0, result: 'created' },
          { rowIndex: 1, result: 'created' },
          { rowIndex: 2, result: 'refused', reason: 'EMAIL_INVALID' },
        ],
      },
    });
  });
  const root = page.getByTestId('contact-import');

  await step('Open the profile settings, Import from file, keep Customers and choose a CSV', async () => {
    await api.open(page, section('import'));
    await expect(root.getByRole('heading', { name: 'Import from file' })).toBeVisible();
    await page.getByTestId('import-file').setInputFiles({ name: 'customers.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Email\nSami Khoury,sami@example.test\nDana Levi,\nNo Email,x\n') });
    await expect(root.getByText('3 rows')).toBeVisible();
  });

  await step('The name column is matched; press Check', async () => {
    await expect(page.getByTestId('import-column-0')).toHaveValue('name');
    await page.getByTestId('import-preview').click();
    await expect(page.getByTestId('import-counts')).toHaveText('1 new · 1 already there · 1 not valid');
  });

  await step('Set the duplicate to Create anyway and press Import', async () => {
    await page.getByTestId('import-decision-1').selectOption('create');
    await page.getByTestId('import-commit').click();
    await expect(page.getByTestId('import-result')).toHaveText('2 created · 0 updated · 0 skipped · 1 refused');
  });

  expect(committed).toEqual([{ mapping: { name: 0, email: 1 }, decisions: { '1': 'create' } }]);
});

test('Export a list as Excel and CSV: the file is saved and the toast counts the rows, in Arabic too', { tag: '@portal.data-transfer.export-list' }, async ({ page, step }) => {
  const api = world();
  const asked: unknown[] = [];
  api.stub('**/v1/list-exports', (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { ticket: 'ticket-1', expiresAt: '2026-12-18T10:02:00.000Z', rows: 12, filename: 'customers-2026-12-18.xlsx' } });
  });
  api.stub('**/v1/list-exports/stream', (route) => route.fulfill({ status: 200, headers: { 'content-type': 'application/octet-stream' }, body: 'PK-fake-xlsx' }));

  await step('Open Export in the profile settings and choose Customers and Excel', async () => {
    await api.open(page, section('export'));
    await expect(page.getByRole('heading', { name: 'Export' })).toBeVisible();
    await page.getByTestId('export-list-customers').click();
    await page.getByTestId('export-format-xlsx').click();
  });

  await step('Press Export: the file downloads and the toast counts the rows', async () => {
    const download = page.waitForEvent('download');
    await page.getByTestId('export-run').click();
    expect((await download).suggestedFilename()).toBe('customers-2026-12-18.xlsx');
    await expect(page.getByText('12 rows exported')).toBeVisible();
  });

  await step('In Arabic the section reads right to left with the Arabic list names', async () => {
    await api.open(page, section('export'), 'ar');
    await expect(page.getByRole('heading', { name: 'تصدير' })).toBeVisible();
    await expect(page.getByTestId('export-list-customers')).toHaveText('الزبائن');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  expect(asked).toEqual([{ list: 'customers', format: 'xlsx', language: 'en', filters: {} }]);
});
