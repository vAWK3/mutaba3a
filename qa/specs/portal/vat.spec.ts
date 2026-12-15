import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { ApprovalApi, FIRM } from '../../support/approvalApi';

/** MUT-313 (firm-books §7, MUT-298 ux §3.5): Firm › VAT over an in-memory API. */

const PHONE = { width: 375, height: 812 };
const BILL = '33333333-3333-4333-8333-333333333333';
const row = (over: Record<string, unknown>) => ({ kind: 'expense', id: 'eeeeeeee-0000-4000-8000-000000000001', date: '2026-10-12', currency: 'ILS', net: '50.00', vat: '8.50', gross: '58.50', title: 'Toner', vendor: 'Shop', customerId: null, projectId: null, ...over });
const VAT = {
  summary: {
    currencies: [
      { currency: 'ILS', outputVat: '170.00', inputVat: '25.50', difference: '144.50', unrecordedCount: 1 },
      { currency: 'JOD', outputVat: '0.000', inputVat: '1.700', difference: '-1.700', unrecordedCount: 0 },
    ],
  },
  rows: {
    'ILS:output': [row({ kind: 'receivable', id: '44444444-4444-4444-8444-444444444444', net: '1000.00', vat: '170.00', gross: '1170.00', title: 'Retainer', vendor: null })],
    'ILS:input': [row({}), row({ kind: 'bill', id: BILL, date: '2026-10-10', title: 'Paper', vendor: 'Al-Quds Stationery', net: '100.00', vat: '17.00', gross: '117.00' })],
    'ILS:unrecorded': [row({ id: 'eeeeeeee-0000-4000-8000-000000000002', title: 'Parking', vendor: null, net: null, vat: null, gross: '10.00' })],
  },
};

test('The VAT summary shows sales, purchases and the difference per currency, with the rows behind each side', { tag: '@portal.vat.summary' }, async ({ page, step }) => {
  const api = new ApprovalApi({ viewer: 'BOOKKEEPER', vat: VAT });

  await step('Open Firm › VAT', async () => {
    await api.open(page, `/p/${FIRM}/firm/vat`);
    await expect(page.getByRole('heading', { level: 1, name: 'VAT for your accountant' })).toBeVisible();
    await expect(page.getByText('May still change')).toBeVisible();
    const ils = page.getByRole('region', { name: 'ILS' });
    await expect(ils).toContainText('On sales');
    await expect(ils).toContainText('144.50');
    await expect(page.getByRole('region', { name: 'JOD' })).toContainText('1.700');
    expect(api.calls('GET', '/v1/summaries/vat')[0]!.path).toBe('/v1/summaries/vat');
  });

  await step('Open the rows behind purchases and those with no VAT recorded', async () => {
    await page.getByRole('radio', { name: 'Purchases' }).click();
    await expect(page.getByRole('table', { name: 'Rows' })).toContainText('Al-Quds Stationery');
    await page.getByRole('button', { name: '1 with no VAT recorded' }).click();
    const table = page.getByRole('table', { name: 'Rows' });
    await expect(table.getByRole('columnheader', { name: 'Amount' })).toBeVisible();
    await expect(table).toContainText('10.00');
    for (const word of [/return/i, /filing/i, /compliant/i, /\bfinal\b/i]) await expect(page.getByRole('main')).not.toContainText(word);
  });

  await step('Open it in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await page.goto('about:blank');
    await api.open(page, `/p/${FIRM}/firm/vat`, 'ar');
    await expect(page.getByRole('heading', { level: 1, name: 'ملخّص الضريبة للمحاسب' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Firm VAT, Arabic, 375');
  });
});

/** MUT-1278: a walk-in sale's 320 has no Owed, so the server lists it as a `document` row (its printed name and number). */
const WALK_IN = {
  summary: { currencies: [{ currency: 'ILS', outputVat: '260.00', inputVat: '0.00', difference: '260.00', unrecordedCount: 0 }] },
  rows: {
    'ILS:output': [
      row({ kind: 'document', id: '55555555-5555-4555-8555-555555555555', date: '2026-10-14', net: '500.00', vat: '90.00', gross: '590.00', title: 'Tax invoice/receipt 12', vendor: null }),
      row({ kind: 'receivable', id: '44444444-4444-4444-8444-444444444444', net: '1000.00', vat: '170.00', gross: '1170.00', title: 'Retainer', vendor: null }),
    ],
    'ILS:input': [],
    'ILS:unrecorded': [],
  },
};

test('A tax invoice/receipt issued for money received with no client counts in output VAT, on its own row', { tag: '@portal.vat.walk-in-sale' }, async ({ page, step }) => {
  const api = new ApprovalApi({ viewer: 'BOOKKEEPER', vat: WALK_IN });

  await step('Issue a tax invoice/receipt on a Received with no client, then open Firm › VAT for its month', async () => {
    await api.open(page, `/p/${FIRM}/firm/vat`);
    await expect(page.getByRole('region', { name: 'ILS' })).toContainText('260.00');
  });

  await step('Open the rows behind sales', async () => {
    await page.getByRole('radio', { name: 'Sales' }).click();
    const table = page.getByRole('table', { name: 'Rows' });
    const walkIn = table.getByRole('row').filter({ hasText: 'Tax invoice/receipt 12' });
    await expect(walkIn).toContainText('500.00');
    await expect(walkIn).toContainText('90.00');
    const url = page.url();
    await walkIn.click();
    expect(page.url()).toBe(url);
  });
});
