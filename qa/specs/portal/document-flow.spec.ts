import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, uid, type StubIssuedSeed } from '../../support/portalApi';

/** MUT-2142 (DOCUMENT_FLOW, layout A). Written with the build, not run yet (sprint 2026-12-17): QA runs it before the release. */
const docId = (n: number) => uid(0xd0, 500 + n);
const item = (id: string, docType: string, displayNumber: string, state: string, relation: string, current = false) => ({ id, docType, number: 1, displayNumber, issuedAt: '2026-12-10T10:00:00.000Z', state, relation, current });
const doc = (extra: Partial<StubIssuedSeed> = {}): StubIssuedSeed => ({
  docType: 'PAYMENT_REQUEST', number: 1007, customerId: customer(0).id, customerName: 'Client 1', gross: '1180.00', documentDate: '2026-12-08', settlement: 'OPEN', delivery: 'SENT', to: 'a@b.test', ...extra,
});
const world = (docs: StubIssuedSeed[]) =>
  new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, today: '2026-12-11', invoicing: 'ready', issuedDocs: { [OFFICE_A]: docs }, documentFeatures: { send: true, actions: true } });
const page0 = `/p/${OFFICE_A}/documents/issued/${docId(0)}`;

test('A transaction invoice offers Record payment as its next step and the credit note in Actions', { tag: '@portal.document-flow.next-step-bar' }, async ({ page, step }) => {
  const api = world([
    doc({
      flow: {
        nextSteps: {
          main: { action: 'RECORD_PAYMENT', docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: '$self', quoteId: null, fromEntry: null, amount: '1180.00', currency: 'ILS' },
          others: [{ action: 'ISSUE', docType: 'CREDIT_NOTE', appliesToDocumentId: '$self', quoteId: null, fromEntry: null, amount: '1180.00', currency: 'ILS' }],
        },
        chain: [],
      },
    }),
  ]);
  await step('Open a transaction invoice that has something to collect, with document flow on', async () => {
    await api.open(page, page0);
    await expect(page.getByTestId('issued-doc-title')).toContainText('1007');
  });
  await step('Read the rail and the bar', async () => {
    await expect(page.getByTestId('next-step')).toContainText('Tax invoice/receipt');
    await expect(page.getByTestId('issued-main-action')).toHaveText('Record payment');
  });
  await step('Choose Actions', async () => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(page.getByRole('menuitem').first()).toContainText('credit note');
  });
});

test('Linked documents lists the chain in order, marks the current one and opens another', { tag: '@portal.document-flow.linked-documents' }, async ({ page, step }) => {
  const chain = [item(docId(0), 'QUOTE', 'QT-0001', 'ISSUED', 'ROOT'), item(docId(1), 'PAYMENT_REQUEST', '1007', 'OPEN', 'ISSUED_FROM_QUOTE', true), item(docId(2), 'TAX_INVOICE_RECEIPT', 'RC-0007', 'COLLECTED', 'SETTLES_REQUEST')];
  const api = world([doc({ number: 1, docType: 'QUOTE' }), doc({ flow: { nextSteps: { main: null, others: [] }, chain } }), doc({ number: 1009, docType: 'TAX_INVOICE_RECEIPT', settlement: 'PAID' })]);
  await step('Open the middle document of a three-document chain', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued/${docId(1)}`);
    const list = page.getByTestId('linked-documents');
    await expect(list.getByRole('button')).toHaveCount(3);
    await expect(list.getByRole('button').nth(1)).toHaveAttribute('aria-current', 'true');
  });
  await step('Choose the first document in Linked documents', async () => {
    await page.getByTestId('linked-documents').getByRole('button').first().click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('1');
  });
});

test('A document with nothing left to do shows no Next step', { tag: '@portal.document-flow.paid-nothing-left' }, async ({ page, step }) => {
  const api = world([doc({ docType: 'TAX_INVOICE', settlement: 'PAID', flow: { nextSteps: { main: null, others: [] }, chain: [] } })]);
  await step('Open a collected tax invoice, with document flow on', async () => {
    await api.open(page, page0);
    await expect(page.getByTestId('next-step')).toHaveCount(0);
    await expect(page.getByTestId('issued-main-action')).toHaveText('Download');
  });
});

test('With document flow off the page is as it was', { tag: '@portal.document-flow.flow-off' }, async ({ page, step }) => {
  const api = world([doc()]);
  await step('Open a transaction invoice that has something to collect, with document flow off', async () => {
    await api.open(page, page0);
    await expect(page.getByTestId('next-step')).toHaveCount(0);
    await expect(page.getByTestId('linked-documents')).toHaveCount(0);
  });
});

const taxStep = (appliesToDocumentId: string, amount: string) => ({ action: 'ISSUE', docType: 'TAX_INVOICE', appliesToDocumentId, quoteId: null, fromEntry: null, amount, currency: 'ILS' });

test('A receipt with no tax document offers Tax invoice and issues it for the receipt', { tag: '@portal.document-flow.receipt-then-tax-invoice' }, async ({ page, step }) => {
  const api = world([doc({ docType: 'RECEIPT', number: 12, settlement: null, gross: '590.00', flow: { nextSteps: { main: taxStep('$self', '590.00'), others: [] }, chain: [] } })]);
  await step('Open a receipt that has no tax document, with document flow on', async () => {
    await api.open(page, page0);
    await expect(page.getByTestId('next-step')).toContainText('590.00');
  });
  await step('Choose the Tax invoice button', async () => {
    await expect(page.getByTestId('issued-main-action')).toContainText('Tax invoice');
    await page.getByTestId('issued-main-action').click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
  });
  await step('Issue', async () => {
    await page.getByTestId('issue-submit').click();
    await expect.poll(() => api.calls('POST', /\/issued-documents$/).some((c) => JSON.stringify(c.body).includes('appliesToDocumentId'))).toBe(true);
  });
});

test('A transaction invoice offers Tax invoice in Actions and issues it for the open amount', { tag: '@portal.document-flow.transaction-invoice-then-tax-invoice' }, async ({ page, step }) => {
  const api = world([doc({ flow: { nextSteps: { main: null, others: [taxStep('$self', '1180.00')] }, chain: [] } })]);
  await step('Open a transaction invoice with an open amount, with document flow on', async () => {
    await api.open(page, page0);
    await expect(page.getByTestId('issued-doc-title')).toContainText('1007');
  });
  await step('Choose Actions, then Tax invoice', async () => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(page.getByRole('menuitem').first()).toContainText('Tax invoice');
    await page.getByRole('menuitem').first().click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
  });
  await step('Issue', async () => {
    await page.getByTestId('issue-submit').click();
    await expect.poll(() => api.calls('POST', /\/issued-documents$/).some((c) => JSON.stringify(c.body).includes('appliesToDocumentId'))).toBe(true);
  });
});
