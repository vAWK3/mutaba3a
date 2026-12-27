import { expectNoHorizontalOverflow } from '../../support/brand';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, receivable, type StubIssuedSeed } from '../../support/portalApi';

/** MUT-2539: Income of the new navigation (portal_nav): one list with its states, search, filters and totals. Written with the build, not run yet. */
const BUSINESS = { ...office(OFFICE_A, 'Nour Studio'), business: true };
const [C1, C2] = [customer(0).id, customer(1).id];
const INCOME = `/p/${OFFICE_A}/owed`;
const DOCS: StubIssuedSeed[] = [
  { docType: 'TAX_INVOICE', number: 1007, customerId: C1, customerName: 'Client 1', gross: '1180.00', documentDate: '2026-12-08', settlement: 'OPEN', dueDate: '2099-12-31', delivery: 'NOT_SENT' },
  { docType: 'TAX_INVOICE', number: 1006, customerId: C2, customerName: 'Client 2', gross: '2360.00', documentDate: '2026-12-02', settlement: 'OPEN', dueDate: '2026-12-01', overdue: true, delivery: 'NOT_SENT' },
  { docType: 'TAX_INVOICE', number: 1004, customerId: C1, customerName: 'Client 1', gross: '826.00', documentDate: '2026-12-01', settlement: 'PAID', delivery: 'SENT' },
];
const NOTE: StubIssuedSeed = { docType: 'DELIVERY_NOTE', number: 12, customerId: C1, customerName: 'Client 1', gross: '0.00', documentDate: '2026-12-09', note: { lines: [{ description: 'Flour', quantity: '3', unit: 'bag' }] } };
const world = (docs: StubIssuedSeed[] = DOCS, extra: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) =>
  new FakeApi({ profiles: [BUSINESS], clients: 3, today: '2026-12-11', invoicing: 'ready', issuedDocs: { [OFFICE_A]: docs }, documentFeatures: { send: true }, extraFeatures: ['business_terms', 'portal_nav'], ...extra });

test('Income has its states, search and totals, and keeps them in the address', { tag: '@portal.income-documents.income-page' }, async ({ page, step }) => {
  const api = world();
  await step('Open Income with the new navigation on', async () => {
    await api.open(page, INCOME, 'ar');
    await expect(page.getByTestId('income-row')).toHaveCount(3);
    await api.open(page, INCOME, 'en');
    await expect(page.getByRole('tab')).toHaveText(['All', 'To collect', 'Collected', 'To issue', 'Written off']);
    await expect(page.getByRole('group', { name: 'Total' })).toContainText('4,366.00');
  });
  await step('Choose To collect, then Late', async () => {
    await page.getByRole('tab', { name: 'To collect' }).click();
    await expect(page.getByTestId('income-row')).toHaveCount(2);
    await expect(page.getByTestId('income-totals')).toContainText('3,540.00');
    await page.getByTestId('income-filter-late').click();
    await expect(page.getByTestId('income-row')).toHaveCount(1);
    await expect(page.getByTestId('income-totals')).toContainText('2,360.00');
    await expect(page).toHaveURL(/late=true/);
  });
  await step('Search for a customer on All', async () => {
    await page.getByRole('tab', { name: 'All' }).click();
    await page.getByPlaceholder('Search income').fill('client 1');
    await expect(page.getByTestId('income-row')).toHaveCount(2);
    await expect(page.getByTestId('income-totals')).toContainText('2,006.00');
    await expect(page).toHaveURL(/q=client/);
  });
  await step('Open the old address of what is overdue', async () => {
    await api.open(page, `${INCOME}?view=owed&late=true`, 'en');
    await expect(page.getByTestId('income-row')).toHaveCount(1);
    await expect(page.getByTestId('income-filter-late')).toHaveAttribute('aria-pressed', 'true');
  });
});

test('A delivery note waits under To issue until its invoice is made', { tag: '@portal.income-documents.income-note-invoice' }, async ({ page, step }) => {
  const api = world([...DOCS, NOTE], { documentTypes: { offer: 'CHIP' } });
  await step('Open To issue with a delivery note no invoice bills', async () => {
    await api.open(page, `${INCOME}?view=documents&state=to-issue`, 'en');
    await expect(page.getByTestId('income-row')).toContainText('not invoiced yet');
  });
  await step('Press Make the invoice, give the price and issue it', async () => {
    await page.getByTestId('income-make-invoice').click();
    const form = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(form.getByLabel('Description')).toHaveValue(/Flour/);
    await form.getByRole('textbox', { name: /price/i }).fill('25');
    await form.getByTestId('issue-submit').click();
    await expect.poll(() => (api.last('POST', '/v1/issued-documents')?.body as { fromDeliveryNote?: string } | undefined)?.fromDeliveryNote).toBeTruthy();
  });
  await step('Open To issue again', async () => {
    await api.open(page, `${INCOME}?view=documents&state=to-issue`, 'en');
    await expect(page.getByTestId('income-make-invoice')).toHaveCount(0);
  });
});

test('A delivery note invoiced another way leaves To issue and comes back', { tag: '@portal.income-documents.income-note-not-for-invoice' }, async ({ page, step }) => {
  const api = world([...DOCS, NOTE], { documentTypes: { offer: 'CHIP' }, documentFeatures: { send: true, actions: true } });
  let noteId = '';
  await step('Open To issue with a delivery note no invoice bills and press Not for invoice', async () => {
    await api.open(page, `${INCOME}?view=documents&state=to-issue`, 'en');
    await expect(page.getByTestId('income-totals')).toHaveCount(0);
    noteId = (await page.getByTestId('income-row').locator('[data-doc-id]').getAttribute('data-doc-id'))!;
    await page.getByTestId('income-not-for-invoice').click();
    await expect(page.getByTestId('income-row')).toHaveCount(0);
    await expect(page.getByTestId('income-totals')).toHaveCount(0);
  });
  await step('Press Undo, then Not for invoice again', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('income-row')).toHaveCount(1);
    await page.getByTestId('income-not-for-invoice').click();
    await expect(page.getByTestId('income-row')).toHaveCount(0);
  });
  await step('Open the note’s page and press Back to invoice', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued/${noteId}`, 'en');
    await expect(page.getByTestId('delivery-note-mark')).toContainText('Not for invoice');
    await page.getByTestId('delivery-note-back-to-invoice').click();
    await expect(page.getByTestId('delivery-note-mark')).toHaveCount(0);
    await api.open(page, `${INCOME}?view=documents&state=to-issue`, 'en');
    await expect(page.getByTestId('income-row')).toHaveCount(1);
  });
});

test('Another program’s invoice is marked, and what was written off comes back with Undo', { tag: '@portal.income-documents.income-external-written-off' }, async ({ page, step }) => {
  const off = { ...receivable(1, { customerId: C1, gross: '450.00' }), writtenOff: { amount: '450.00', on: '2026-12-05', reason: null } };
  const entry = { customerId: C1, client: 'Client 1', dueDate: null, overdue: false, currency: 'ILS' as const };
  const api = world(DOCS, {
    receivables: [off as never],
    incomeEntries: [
      { ...entry, source: 'owed', id: 'a0000000-0000-4000-8000-0000000000e1', number: 'CHG-1', title: 'Design', date: '2026-12-04', amount: '700.00', left: '700.00', state: 'TO_COLLECT', mark: 'ISSUED_ELSEWHERE', external: { number: 'EXT-5', documentDate: '2026-12-04', docType: 'TAX_INVOICE' } },
      { ...entry, source: 'owed', id: off.id, number: 'CHG-2', title: 'Old job', date: '2026-10-04', amount: '450.00', left: '0.00', state: 'WRITTEN_OFF', mark: 'WITHOUT_DOCUMENT', writtenOff: { receivableId: off.id, amount: '450.00', on: '2026-12-05', reason: null } },
    ],
  });
  await step('Open Income and press From another program', async () => {
    await api.open(page, INCOME, 'en');
    await page.getByTestId('income-filter-external').click();
    await expect(page.getByTestId('income-row')).toHaveCount(1);
    await expect(page.getByTestId('income-row')).toContainText('EXT-5');
  });
  await step('Open the address Books check links to and press Undo', async () => {
    await api.open(page, `${INCOME}?writtenOff=true`, 'en');
    await expect(page.getByTestId('income-row-state')).toHaveText('Written off');
    await page.getByTestId('income-undo-write-off').click();
    await expect.poll(() => api.last('POST', `/v1/receivables/${off.id}/undo-write-off`)).toBeTruthy();
  });
});

test('Documents not sent are picked and sent together', { tag: '@portal.income-documents.income-bulk' }, async ({ page, step }) => {
  const api = world();
  await step('Open Income and press Not sent', async () => {
    await api.open(page, INCOME, 'en');
    await page.getByTestId('income-filter-not-sent').click();
    await expect(page.getByTestId('income-row')).toHaveCount(2);
  });
  await step('Pick them all and send', async () => {
    await page.getByTestId('income-pick-all').check();
    await page.getByRole('button', { name: /^Send/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Send/ }).click();
    await expect.poll(() => api.bulkSends.filter((s) => !s.dryRun).length).toBe(1);
  });
});

test('Income shows Date and Due, and the document lists all its dates', { tag: '@portal.income-documents.dates' }, async ({ page, step }) => {
  const api = world();
  await step('Open Income and read Date and Due', async () => {
    await api.open(page, INCOME, 'en');
    const row = page.getByTestId('income-row').filter({ hasText: '1006' });
    await expect(row.locator('.hp-idoc-date')).toHaveText('Dec 2, 2026');
    await expect(row.locator('.hp-idoc-due')).toHaveText('Dec 1, 2026');
  });
  await step('Open the document and read its dates', async () => {
    await page.getByTestId('income-row').filter({ hasText: '1006' }).locator('.hp-idoc-row').click();
    await expect(page.getByTestId('issued-panel').getByTestId('issued-due')).toContainText('Dec 1, 2026');
    await page.keyboard.press('Escape');
  });
  await step('Read the same list in Arabic', async () => {
    await api.open(page, INCOME, 'ar');
    await expect(page.locator('.hp-idoc-head')).toContainText('موعد الدفع');
  });
  await step('Read it on a narrow window: one date per row', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, INCOME, 'en');
    await expect(page.getByTestId('income-row').filter({ hasText: '1006' }).locator('.hp-doc-narrow-date')).toHaveText('Due Dec 1, 2026');
  });
  // MUT-1793: the list folds by its own width, so the widths between a phone and a wide desktop are read too
  for (const width of [800, 1024, 1180, 1280]) {
    await step(`Read it in a ${width} px window: nothing is cut`, async () => {
      await page.setViewportSize({ width, height: 800 });
      await api.open(page, INCOME, 'en');
      const rows = page.getByTestId('income-row');
      await expect(rows.first()).toBeVisible();
      const folded = await rows.first().locator('.hp-doc-narrow-date').isVisible();
      expect(await rows.first().locator('.hp-idoc-due').isVisible() && folded).toBe(false);
      const cut = await rows.evaluateAll((all) =>
        all.flatMap((row) => [...row.querySelectorAll<HTMLElement>('[class*="hp-idoc-"], .hp-doc-narrow-date')]
          .filter((cell) => cell.clientWidth > 0 && cell.scrollWidth > cell.clientWidth + 1)
          .map((cell) => `${cell.className}: ${cell.textContent}`)));
      expect(cut).toEqual([]);
      await expectNoHorizontalOverflow(page, `portal.income-documents.dates at ${width}`);
      await page.screenshot({ path: `/private/tmp/claude-501/s/792081760214/scratchpad/hp-idoc-${width}.png` });
    });
  }
});
