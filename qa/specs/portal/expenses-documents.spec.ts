import { expectNoHorizontalOverflow } from '../../support/brand';
import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, category, expense, libraryReceipt, todayInJerusalem } from '../../support/portalApi';
import { stubBill } from '../../support/billsApi';

/**
 * MUT-2070 (epic MUT-2025, layout C, flag business_terms): Expenses reads supplier documents. Written with the build
 * (sprint mode), not run yet. The in-memory API passes `backing` and `suggest` through as seeded.
 */
const TODAY = todayInJerusalem();
const FIRM = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' as const };
const doc = (kind: string) => ({ receiptId: 'c0000000-0000-4000-8000-000000000001', kind });
const BACKED = { state: 'TO_PAY' as const, documents: [doc('TAX_INVOICE')], vatDeductible: true };
const PLAIN = { state: 'TO_PAY' as const, documents: [doc('BILL')], vatDeductible: false };
const EXPENSES = `/p/${OFFICE_A}/expenses`;
const seed = (extra: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) =>
  new FakeApi({
    profiles: [FIRM],
    extraFeatures: ['business_terms'],
    bills: [stubBill(1, TODAY, { vendor: 'Nablus Print House', reference: '0141', dueIn: -3, backing: BACKED }), stubBill(2, TODAY, { vendor: 'Al-Quds Supplies', dueIn: 20, backing: PLAIN })],
    ...extra,
  });

test('Expenses opens on Documents with the supplier documents still to pay', { tag: '@portal.expenses-documents.backing-to-pay' }, async ({ page, step }) => {
  const api = seed();
  await step('Open Expenses on a business profile with two unpaid supplier bills, one of them overdue', async () => {
    await api.open(page, EXPENSES, 'ar');
  });
  await step('Read the To pay rows in Arabic, then in English', async () => {
    const rows = page.getByTestId('expense-document-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).getByTestId('expense-document-overdue')).toBeVisible();
    await expect(rows.nth(0).getByTestId('expense-document-state')).toHaveCount(0);
    await expect(rows.nth(1).getByTestId('expense-document-state')).toHaveText('للدفع');
    await api.open(page, EXPENSES, 'en');
    await expect(page.getByTestId('expense-document-row').nth(1).getByTestId('expense-document-state')).toHaveText('To pay');
    await page.getByRole('tab', { name: 'To pay' }).click();
    await expect(page.getByTestId('bucket-row-expense')).toHaveCount(0);
  });
});

test('Paid lists the expenses that carry their document, and All lists the To pay rows first', { tag: '@portal.expenses-documents.backing-paid' }, async ({ page, step }) => {
  const paid = { ...expense(1, { amount: '1170.00', vendor: 'Paid Supplier', title: 'Toner', occurredOn: TODAY }), backing: { state: 'PAID', documents: [doc('TAX_INVOICE_RECEIPT')], proof: true, vatDeductible: true, awaiting: null } };
  const api = seed({ expenses: [paid as never], bills: [stubBill(1, TODAY, { vendor: 'Nablus Print House', backing: BACKED })] });
  await step('Open Expenses with one bill to pay and one paid expense with its tax invoice/receipt', async () => {
    await api.open(page, EXPENSES, 'ar');
    await api.open(page, EXPENSES, 'en');
  });
  await step('Open All, then Paid', async () => {
    const rows = page.getByTestId('expense-document-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAttribute('data-source', 'bill');
    await expect(rows.nth(1)).toHaveAttribute('data-source', 'expense');
    await page.getByRole('tab', { name: 'Paid' }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0).getByTestId('expense-document-state')).toHaveText('Paid');
  });
});

test('Deductible VAT is the figure beside a tax invoice and a dash without one', { tag: '@portal.expenses-documents.backing-deductible-vat' }, async ({ page, step }) => {
  const api = seed({ bills: [stubBill(1, TODAY, { vendor: 'Nablus Print House', backing: BACKED }), stubBill(2, TODAY, { vendor: 'Al-Quds Supplies', backing: PLAIN })] });
  await step('Open Expenses with a bill backed by a tax invoice and a bill backed only by a transaction invoice', async () => {
    await api.open(page, EXPENSES, 'ar');
    await api.open(page, EXPENSES, 'en');
  });
  await step('Read the Deductible VAT column', async () => {
    const vat = page.getByTestId('expense-document-vat');
    await expect(vat.nth(0)).toContainText('170.00');
    await expect(vat.nth(1)).toHaveText('—');
  });
});

test('A Needs receipt row with a supplier tax invoice offers To pay; one tap makes it a bill under To pay', { tag: '@portal.expenses-documents.backing-needs-receipt-to-pay' }, async ({ page, step }) => {
  // The edit drawer saves only with a category (the form requires one), so the expense carries one.
  const printing = category(1, 'Printing');
  const waiting = { ...expense(1, { amount: '585.00', vendor: 'Nablus Print House', title: 'Printing', occurredOn: TODAY, categoryId: printing.id }), backing: { state: 'PAID', documents: [doc('TAX_INVOICE')], proof: false, vatDeductible: true, awaiting: 'NEEDS_RECEIPT' } };
  const api = seed({ expenses: [waiting as never], bills: [], categories: [printing] });
  await step('Open Needs receipt with an expense that has a supplier tax invoice and no proof of payment', async () => {
    await api.open(page, `${EXPENSES}?view=needs`, 'ar');
    await api.open(page, `${EXPENSES}?view=needs`, 'en');
    await expect(page.getByTestId('needs-receipt-to-pay')).toBeVisible();
  });
  await step('Press To pay and save with Not paid yet chosen', async () => {
    await page.getByTestId('needs-receipt-to-pay').click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('button', { name: 'Not paid yet' })).toHaveAttribute('aria-pressed', 'true');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('needs-receipt-row')).toHaveCount(0);
    expect(api.last('POST', `/v1/expenses/${waiting.id}/make-bill`)).toBeTruthy();
  });
  await step('Open Documents on To pay', async () => {
    await api.open(page, `${EXPENSES}?state=to-pay`, 'en');
    await expect(page.getByTestId('expense-document-row')).toHaveCount(1);
  });
});

test('A scan read as a supplier bill opens on Not paid yet, and the person can switch back', { tag: '@portal.expenses-documents.review-suggests-to-pay' }, async ({ page, step }) => {
  const read = {
    readerVersion: 'phone-1.4',
    date: { value: TODAY, source: 'qr', confidence: 0.98 },
    totalMinor: { value: '117000', source: 'qr', confidence: 0.98 },
    currency: { value: 'ILS', source: 'qr', confidence: 0.98 },
    vendorName: { value: 'Al-Quds Office Supplies', source: 'qr', confidence: 0.95 },
  };
  const scan = libraryReceipt(1, { filename: 'invoice-88231.jpg', suggested: read, receivedOn: TODAY, suggest: 'BILL' });
  const api = seed({ receipts: [scan], bills: [] });
  await step('Open a To-review scan the server suggests as a bill', async () => {
    await api.open(page, `${EXPENSES}/receipts/${scan.id}`, 'ar');
    await api.open(page, `${EXPENSES}/receipts/${scan.id}`, 'en');
    const question = page.getByRole('group', { name: 'How was it paid?' });
    await expect(question.getByRole('button', { name: 'Not paid yet' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Save bill' })).toBeVisible();
  });
  await step('Choose a paid answer', async () => {
    await page.getByRole('group', { name: 'How was it paid?' }).getByRole('button', { name: 'Card' }).click();
    await expect(page.getByRole('button', { name: 'Approve and file' })).toBeVisible();
  });
});

/** MUT-2387 (sprint mode, not run). */
test('Show without document mixes expenses with no receipt into the Paid rows', { tag: '@portal.expenses-documents.show-without-document' }, async ({ page, step }) => {
  const documented = { ...expense(1, { amount: '1170.00', vendor: 'Paid Supplier', title: 'Toner', occurredOn: TODAY }), backing: { state: 'PAID', documents: [doc('TAX_INVOICE_RECEIPT')], proof: true, vatDeductible: true, awaiting: null } };
  const bare = { ...expense(2, { amount: '240.00', vendor: 'North Station', title: 'Fuel', occurredOn: TODAY }), backing: { state: 'PAID', documents: [], proof: false, vatDeductible: false, awaiting: 'NEEDS_RECEIPT' } };
  const api = seed({ expenses: [documented as never, bare as never], bills: [stubBill(1, TODAY, { vendor: 'Nablus Print House', backing: BACKED })] });
  const rows = page.getByTestId('expense-document-row');
  const toggle = page.getByRole('switch', { name: 'Show without document' });
  await step('Open Expenses on a business profile with a bill, a documented expense and one with no receipt', async () => {
    await api.open(page, EXPENSES, 'en');
    await expect(rows).toHaveCount(2);
    await expect(toggle).not.toBeChecked();
  });
  await step('Turn on Show without document', async () => {
    await toggle.click();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toHaveAttribute('data-source', 'bill');
    await expect(page.getByTestId('expense-document-mark')).toHaveText('Needs receipt');
    await expect(page.getByTestId('bucket-row-expense')).toHaveCount(0);
  });
  await step('Open Expenses again, then turn it off', async () => {
    await api.open(page, EXPENSES, 'en');
    await expect(rows).toHaveCount(3);
    await toggle.click();
    await expect(rows).toHaveCount(2);
  });
});


test('Expenses shows Date and Due, and the bill lists all its dates', { tag: '@portal.expenses-documents.dates' }, async ({ page, step }) => {
  const api = seed({ expenses: [expense(1, { amount: '312.00', vendor: 'Paz', title: 'Fuel', occurredOn: '2026-10-03' })] });
  await step('Open Expenses and read Date and Due on the unpaid bills and the paid expense', async () => {
    await api.open(page, EXPENSES, 'en');
    await page.getByRole('tab', { name: 'All' }).click();
    const rows = page.getByTestId('expense-document-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).locator('.hp-xdoc-due')).not.toBeEmpty();
    await expect(rows.nth(2).locator('.hp-xdoc-date')).toHaveText('Oct 3, 2026');
    await expect(rows.nth(2).locator('.hp-xdoc-due')).toBeEmpty();
  });
  await step('Open a bill and read all its dates', async () => {
    await page.getByTestId('expense-document-row').nth(0).click();
    await expect(page.getByRole('dialog').getByTestId('added-line')).toHaveText('Added Nov 1, 2026');
    await page.keyboard.press('Escape');
  });
  await step('Read the same list in Arabic', async () => {
    await api.open(page, EXPENSES, 'ar');
    await expect(page.locator('.hp-xdoc-head')).toContainText('موعد الدفع');
  });
  await step('Read it on a narrow window: one date per row', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, EXPENSES, 'en');
    await expect(page.getByTestId('expense-document-row').nth(0).locator('.hp-doc-narrow-date')).toHaveText(/^Due /);
    await expect(page.getByTestId('expense-document-row').nth(0).locator('.hp-xdoc-due')).toBeHidden();
  });
  // MUT-1793: the list folds by its own width, so the widths between a phone and a wide desktop are read too
  for (const width of [800, 1024, 1180, 1280]) {
    await step(`Read it in a ${width} px window: nothing is cut`, async () => {
      await page.setViewportSize({ width, height: 800 });
      await api.open(page, EXPENSES, 'en');
      const rows = page.getByTestId('expense-document-row');
      await expect(rows.first()).toBeVisible();
      const folded = await rows.first().locator('.hp-doc-narrow-date').isVisible();
      expect(await rows.first().locator('.hp-xdoc-due').isVisible() && folded).toBe(false);
      const cut = await rows.evaluateAll((all) =>
        all.flatMap((row) => [...row.querySelectorAll<HTMLElement>('[class*="hp-xdoc-"], .hp-doc-narrow-date')]
          .filter((cell) => cell.clientWidth > 0 && cell.scrollWidth > cell.clientWidth + 1)
          .map((cell) => `${cell.className}: ${cell.textContent}`)));
      expect(cut).toEqual([]);
      await expectNoHorizontalOverflow(page, `portal.expenses-documents.dates at ${width}`);
      await page.screenshot({ path: `/private/tmp/claude-501/s/792081760214/scratchpad/hp-xdoc-${width}.png` });
    });
  }
});
