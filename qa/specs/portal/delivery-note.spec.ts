import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, customerSummary, uid } from '../../support/portalApi';

/** MUT-2171 (DELIVERY_NOTES, epic MUT-2133). Written with the build, not run yet (sprint 2026-12-17): QA runs it before the release. */
const C1 = customer(0).id;
const WORLD = {
  profiles: [office(OFFICE_A, 'Nour Studio')],
  invoicing: 'ready' as const,
  clients: 2,
  clientNames: ['Northwind Labs', 'Orchard Co'],
  extraFeatures: ['issue_first'],
};
const NOTE = { docType: 'DELIVERY_NOTE' as const, number: 1, customerId: C1, customerName: 'Northwind Labs', gross: '0.00', documentDate: new Date().toISOString().slice(0, 10), note: { lines: [{ description: 'Awassi sheep', quantity: '12', unit: 'head' }], exitTime: '05:40' } };

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

test('The owner turns the Delivery notes switch off and the drawer follows', { tag: '@portal.delivery-note.switch-owner' }, async ({ page, step }) => {
  const api = new FakeApi({ ...WORLD, documentTypes: { offer: 'CHIP' } });

  await step('Open Profile settings, Invoicing, on a business whose delivery notes are on', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/invoicing`);
    const group = page.getByRole('region', { name: 'Document types' });
    await expect(group.getByRole('switch', { name: 'Delivery notes' })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Turn Delivery notes off', async () => {
    await page.getByRole('switch', { name: 'Delivery notes' }).click();
    await expect(page.getByRole('switch', { name: 'Delivery notes' })).toHaveAttribute('aria-checked', 'false');
  });

  await step('Open Income and choose Issue document', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByRole('button', { name: 'Issue document' }).click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(drawer.getByRole('radio', { name: /^Tax invoice(,|$)/ })).toBeVisible();
    await expect(drawer.getByRole('radio', { name: 'Delivery note' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'More types' })).toHaveCount(0);
  });
});

test("The server's offer decides the chip, More types or nothing", { tag: '@portal.delivery-note.offer-chip-more-hidden' }, async ({ page, step }) => {
  const api = new FakeApi({ ...WORLD, documentTypes: { offer: 'MORE' } });

  await step('Open Issue document on a business whose offer is behind More types', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByRole('button', { name: 'Issue document' }).click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(drawer.getByRole('radio', { name: 'Delivery note' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'More types' })).toBeVisible();
  });

  await step('Choose More types', async () => {
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByRole('button', { name: 'More types' }).click();
    const chip = drawer.getByRole('radio', { name: 'Delivery note' });
    await expect(chip).toHaveAttribute('aria-checked', 'false');
    await expect(chip).toBeFocused();
    await expect(drawer.getByRole('button', { name: 'More types' })).toHaveCount(0);
  });
});

test('A delivery note is issued from its own body, with no VAT and no payment', { tag: '@portal.delivery-note.issue-note' }, async ({ page, step }) => {
  const api = new FakeApi({ ...WORLD, documentTypes: { offer: 'CHIP' }, extraFeatures: ['issue_first', 'document_actions'] });

  await step('Open Issue document and choose a client', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByRole('button', { name: 'Issue document' }).click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByLabel('Client').fill('Northwind');
    await drawer.getByRole('option', { name: /Northwind Labs/ }).click();
  });

  await step('Choose Delivery note', async () => {
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByRole('radio', { name: 'Delivery note' }).click();
    const fields = drawer.getByTestId('delivery-note-fields');
    await expect(fields.getByLabel('Address')).toBeVisible();
    await expect(fields.getByLabel('Exit time')).toBeVisible();
    await expect(drawer.getByTestId('issue-totals')).toHaveCount(0);
    await expect(drawer.getByLabel('Due date')).toHaveCount(0);
  });

  await step('Write Awassi sheep, quantity 12, unit head, and choose Issue delivery note', async () => {
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByLabel('Description').fill('Awassi sheep');
    await drawer.getByLabel(/^Quantity/).fill('12');
    await drawer.getByLabel('Unit').fill('head');
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Delivery note');
    await expect(page.getByTestId('issued-quantities')).toContainText('12 head');
  });
});

test("A client's last delivery note starts the next one", { tag: '@portal.delivery-note.prefill-last-note' }, async ({ page, step }) => {
  const api = new FakeApi({
    ...WORLD,
    documentTypes: { offer: 'CHIP' },
    typeSuggestion: {
      byCustomer: {
        [C1]: { docType: 'DELIVERY_NOTE', source: 'LAST_TO_CLIENT', prefill: { fromDocumentId: 'qa-note', pricesShown: false, lines: [{ description: 'Awassi sheep', kind: 'GOODS', quantity: '12', unit: 'head', unitPrice: null }] } },
      },
    },
  });

  await step('Open Issue document and choose a client whose last document was a delivery note', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByRole('button', { name: 'Issue document' }).click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByLabel('Client').fill('Northwind');
    await drawer.getByRole('option', { name: /Northwind Labs/ }).click();
    await expect(drawer.getByRole('radio', { name: /Delivery note, suggested/ })).toHaveAttribute('aria-checked', 'true');
    const fields = drawer.getByTestId('delivery-note-fields');
    await expect(fields.getByLabel('Description')).toHaveValue('Awassi sheep');
    await expect(fields.getByLabel(/^Quantity/)).toHaveValue('12');
    await expect(fields.getByTestId('delivery-note-from-last')).toBeVisible();
  });
});

test("A delivery note's page, its actions and its cancellation", { tag: '@portal.delivery-note.note-page-actions' }, async ({ page, step }) => {
  const api = new FakeApi({ ...WORLD, documentTypes: { offer: 'CHIP' }, issuedDocs: { [OFFICE_A]: [NOTE] }, extraFeatures: ['issue_first', 'document_actions'] });

  await step('Open a delivery note', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued/${uid(0xd0, 500)}`);
    await expect(page.getByTestId('issued-doc-title')).toContainText('Delivery note');
    await expect(page.getByTestId('issued-quantities')).toContainText('12 head');
    await expect(page.getByTestId('issued-address')).toContainText('Wadi Rd 4');
  });

  await step('Open Actions and choose Cancel delivery note, then confirm', async () => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Issue a similar document' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Cancel delivery note' }).click();
    await page.getByTestId('delivery-note-cancel-confirm').click();
    await expect(page.getByTestId('issued-status')).toContainText('Cancelled');
  });
});

test('Delivery notes in the documents list and on the client page', { tag: '@portal.delivery-note.lists-and-month' }, async ({ page, step }) => {
  const api = new FakeApi({ ...WORLD, documentTypes: { offer: 'CHIP' }, issuedDocs: { [OFFICE_A]: [NOTE] }, extraFeatures: ['issue_first', 'document_actions'], customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', lastPaymentOn: null, status: 'UP_TO_DATE', matters: [] })] });

  await step('Open the documents list of a business that issued delivery notes', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByTestId('income-row').filter({ hasText: 'Delivery note 200-0001' })).toContainText('not invoiced yet');
  });

  await step('Choose the Delivery note type', async () => {
    // the list names no quantities any more; the note's own page does (@portal.delivery-note.note-page-actions)
    await page.getByRole('combobox', { name: 'Type' }).selectOption('DELIVERY_NOTE');
    await expect(page.getByTestId('income-row')).toHaveCount(1);
    await expect(page.getByTestId('income-row')).toContainText('Delivery note 200-0001');
  });

  await step("Open the client's page", async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    await page.getByRole('tab', { name: 'Documents' }).click();
    await expect(page.getByTestId('delivery-note-month')).toContainText('1 note');
    await expect(page.getByTestId('delivery-note-month')).toContainText('12 head');
  });
});
