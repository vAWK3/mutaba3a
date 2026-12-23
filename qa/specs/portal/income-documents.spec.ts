import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, receivable, type StubIssuedSeed } from '../../support/portalApi';

/**
 * MUT-2030 (epic MUT-2025, layout C, flag business_terms): Income reads the documents that stand for an amount. Written with
 * the build (sprint mode), not run yet. The in-memory API applies `billing=true` and answers `paidBy` as the server does.
 */
const BUSINESS = { ...office(OFFICE_A, 'Nour Studio'), business: true };
const [C1, C2] = [customer(0).id, customer(1).id];
const INCOME = `/p/${OFFICE_A}/owed`;
/** MUT-2073 (wireframe B): Income's one State filter; a menu of states instead of a row of tabs. */
const chooseState = async (page: import('@playwright/test').Page, name: string) => {
  await page.getByTestId('income-state-button').click();
  await page.getByRole('menuitem', { name, exact: true }).click();
};
const DOCS: StubIssuedSeed[] = [
  { docType: 'TAX_INVOICE', number: 1007, customerId: C1, customerName: 'Client 1', gross: '1180.00', documentDate: '2026-12-08', settlement: 'OPEN', dueDate: '2099-12-31' },
  { docType: 'TAX_INVOICE', number: 1006, customerId: C2, customerName: 'Client 2', gross: '2360.00', documentDate: '2026-12-02', settlement: 'OPEN', dueDate: '2026-12-01', overdue: true },
  { docType: 'TAX_INVOICE', number: 1005, customerId: C2, customerName: 'Client 2', gross: '590.00', documentDate: '2026-11-25', settlement: 'PARTLY_PAID', outstanding: '300.00', dueDate: '2099-12-20' },
  { docType: 'TAX_INVOICE', number: 1004, customerId: C1, customerName: 'Client 1', gross: '826.00', documentDate: '2026-11-20', settlement: 'PAID' },
];
const world = (docs: StubIssuedSeed[] = DOCS, extra: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) =>
  new FakeApi({ profiles: [BUSINESS], clients: 3, today: '2026-12-11', invoicing: 'ready', issuedDocs: { [OFFICE_A]: docs }, extraFeatures: ['business_terms'], ...extra });

test('The old Receivables address opens To collect, each document with its state word', { tag: '@portal.income-documents.documents-states' }, async ({ page, step }) => {
  const api = world();
  await step('Open Income on a business profile with an unpaid tax invoice, an overdue one and a partly collected one', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`, 'ar');
  });
  await step('Read the rows in Arabic, then in English', async () => {
    await expect(page.getByTestId('income-document-row')).toHaveCount(3);
    await api.open(page, `/p/${OFFICE_A}/receivables`, 'en');
    const rows = page.getByTestId('income-document-row');
    await expect(page.getByTestId('income-state-button')).toContainText('To collect');
    await expect(rows.nth(0).getByTestId('income-document-state')).toHaveText('To collect');
    await expect(rows.nth(1).getByTestId('income-document-overdue')).toBeVisible();
    await expect(rows.nth(1).getByTestId('income-document-state')).toHaveCount(0);
    await expect(rows.nth(2).getByTestId('income-document-state')).toHaveText('Partly collected');
    await expect(rows.nth(2)).toContainText(/300\.00.*left · of.*590\.00/);
  });
});

test('All, To collect and Collected switch the list; the old Received link opens Collected', { tag: '@portal.income-documents.documents-segments' }, async ({ page, step }) => {
  const api = world();
  await step('Open the old Received address on a business profile with a collected tax invoice paid by a receipt', async () => {
    await api.open(page, `${INCOME}?view=received`, 'en');
    const rows = page.getByTestId('income-document-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0).getByTestId('income-document-state')).toHaveText('Collected');
    await expect(page.getByTestId('income-state-button')).toContainText('Collected');
  });
  await step('Open All, then To collect', async () => {
    await chooseState(page, 'All');
    await expect(page.getByTestId('income-document-row')).toHaveCount(4);
    await chooseState(page, 'To collect');
    await expect(page.getByTestId('income-document-row')).toHaveCount(3);
    await expect(page.getByRole('tab')).toHaveCount(0);
  });
});

test('To issue is an entry of the State filter, and only Without document stays a row after the list', { tag: '@portal.income-documents.documents-buckets' }, async ({ page, step }) => {
  const api = world(DOCS, { documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: 'a0000000-0000-4000-8000-0000000000a1', number: 'CHG-2026-0043' }, customerId: C1, amount: '300.00', date: '2026-12-10' }] });
  await step('Open Documents on All with money waiting for a tax invoice', async () => {
    await api.open(page, `${INCOME}?view=documents`, 'en');
    await expect(page.getByTestId('income-document-row')).toHaveCount(4);
    await expect(page.getByTestId('bucket-row-income')).toHaveCount(0);
  });
  await step('Choose To issue in the State filter', async () => {
    await chooseState(page, 'To issue');
    await expect(page).toHaveURL(/view=to-issue/);
  });
});

test('A client page lists the client income documents with their state word', { tag: '@portal.income-documents.documents-client-page' }, async ({ page, step }) => {
  const api = world();
  await step("Open a client's Documents tab on a business profile", async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=documents`, 'en');
    const rows = page.getByTestId('income-document-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).getByTestId('income-document-state')).toBeVisible();
    await expect(page.getByRole('columnheader')).toHaveCount(0);
  });
});

test('A profile without business_terms keeps Owed, Received and the documents table', { tag: '@portal.income-documents.documents-personal-unchanged' }, async ({ page, step }) => {
  const api = world(DOCS, { extraFeatures: [] });
  await step('Open Income on a profile where the server does not name business_terms', async () => {
    await api.open(page, `${INCOME}?view=documents`, 'en');
    await expect(page.getByRole('tab', { name: 'Owed' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Received' })).toBeVisible();
    await expect(page.getByTestId('income-document-row')).toHaveCount(0);
    await expect(page.getByTestId('issued-row').first()).toBeVisible();
  });
});

/** MUT-2077: the two facts, the amount's document and where its money stands, on the Owed drawer and the To issue row (sprint mode, not run). */
test('An Owed drawer says its document and where the money stands', { tag: '@portal.income-documents.backing-line' }, async ({ page, step }) => {
  const owed = { ...receivable(1, { customerId: C1, gross: '1180.00' }), backing: { state: 'PARTLY_COLLECTED', overdue: false, documents: [{ id: 'd1', docType: 'TAX_INVOICE', number: 1007, roles: ['BILLS'] }], awaiting: null } };
  const api = new FakeApi({ profiles: [BUSINESS], clients: 3, today: '2026-12-11', invoicing: 'ready', receivables: [owed], extraFeatures: ['business_terms'] });
  await step('Open an Owed entry of a business profile whose tax invoice is partly collected', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables?income=${owed.id}`, 'en');
    await expect(page.getByTestId('backing-line')).toHaveText('Tax invoice 1007 · Partly collected');
  });
});

test('A To issue row says where its money stands beside the document to issue', { tag: '@portal.income-documents.to-issue-state' }, async ({ page, step }) => {
  const ENTRY = 'a0000000-0000-4000-8000-0000000000a1';
  const PARTLY = 'a0000000-0000-4000-8000-0000000000a2';
  const api = world(DOCS, { documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0043' }, customerId: C1, amount: '300.00', date: '2026-12-10' }, { kind: 'TAX_INVOICE', entry: { kind: 'owed', id: PARTLY, number: 'CHG-2026-0044' }, customerId: C1, amount: '400.00', date: '2026-12-10', backing: { state: 'PARTLY_COLLECTED', remaining: '150.00', gross: '400.00' } }] });
  await step('Open To issue with one Owed waiting for its tax invoice', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`, 'en');
    await expect(page.getByTestId(`due-state-${ENTRY}`)).toHaveText('· To collect');
    await expect(page.getByTestId(`due-state-${PARTLY}`)).toContainText('Partly collected');
    await expect(page.getByTestId(`due-state-${PARTLY}`)).toContainText('left');
  });
});

test('Income opens on Documents, All, on every business profile, with one State filter in place of tabs', { tag: '@portal.income-documents.opens-on-documents' }, async ({ page, step }) => {
  const elsewhere = { ...BUSINESS, issuesInvoicesElsewhere: true };
  const api = new FakeApi({ profiles: [elsewhere], clients: 3, today: '2026-12-11', invoicing: 'ready', issuedDocs: { [OFFICE_A]: DOCS }, extraFeatures: ['business_terms'] });
  await step('Open Income from the pill on a profile that issues in another system', async () => {
    await api.open(page, `/p/${OFFICE_A}`, 'en');
    await page.getByRole('link', { name: 'Income', exact: true }).first().click();
    await expect(page.getByTestId('income-document-row')).toHaveCount(4);
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(page.getByTestId('income-state-button')).toContainText('State');
  });
  await step('Open the State filter', async () => {
    await page.getByTestId('income-state-button').click();
    await expect(page.getByRole('menuitem')).toHaveText(['All', 'To collect', 'Collected', 'To attach']);
  });
});

test('To review in the State filter shows the waiting invoices in place, and the old inbox address lands there', { tag: '@portal.income-documents.to-review-in-place' }, async ({ page, step }) => {
  const elsewhere = { ...BUSINESS, issuesInvoicesElsewhere: true };
  const api = new FakeApi({ profiles: [elsewhere], clients: 3, today: '2026-12-11', invoicing: 'ready', issuedDocs: { [OFFICE_A]: DOCS }, extraFeatures: ['business_terms', 'invoice_inbox'] });
  await step('Open Income on a business profile that issues in another system, with invoices waiting in the inbox', async () => {
    await api.open(page, INCOME, 'en');
    await expect(page.getByTestId('income-document-row')).toHaveCount(4);
  });
  await step('Choose To review in the State filter', async () => {
    await page.getByTestId('income-state-button').click();
    await page.getByRole('menuitem', { name: /^To review/ }).click();
    await expect(page).toHaveURL(/state=to-review/);
    await expect(page.getByTestId('income-state-button')).toContainText('To review');
    await expect(page.getByRole('tab')).toHaveCount(0);
  });
  await step('Open the old invoice inbox address', async () => {
    await page.goto(`${INCOME}/invoices`);
    await expect(page).toHaveURL(/state=to-review/);
    await expect(page.getByTestId('income-state-button')).toContainText('To review');
  });
});

/** MUT-2387 (sprint mode, not run). */
test('Show without document mixes undocumented income into the list, each marked', { tag: '@portal.income-documents.show-without-document' }, async ({ page, step }) => {
  const owed = receivable(1, { customerId: C1, gross: '300.00', title: 'Logo design', postingDate: '2026-12-05' });
  const NUMBER = 'CHG-2026-0043';
  const api = world(DOCS, {
    receivables: [owed],
    incomeEntries: [{ source: 'owed', id: owed.id, number: NUMBER, title: 'Logo design', customerId: C1, client: 'Client 1', date: '2026-12-05', dueDate: '2099-12-31', overdue: false, amount: '300.00', left: '300.00', currency: 'ILS', state: 'TO_COLLECT', mark: 'TO_ISSUE' }],
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: owed.id, number: NUMBER }, customerId: C1, amount: '300.00', date: '2026-12-05' }],
  });
  const rows = page.getByTestId('income-document-row');
  await step('Open Income on a business profile with a tax invoice and money logged with no document', async () => {
    await api.open(page, `${INCOME}?view=documents`, 'en');
    await expect(rows).toHaveCount(4);
    await expect(page.getByRole('switch', { name: 'Show without document' })).not.toBeChecked();
  });
  await step('Turn on Show without document', async () => {
    await page.getByRole('switch', { name: 'Show without document' }).click();
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(1).getByTestId('income-document-mark')).toHaveText('To issue');
    await expect(page.getByTestId('bucket-row-income')).toHaveCount(0);
  });
  await step('Open Income again', async () => {
    await api.open(page, `${INCOME}?view=documents`, 'en');
    await expect(rows).toHaveCount(5);
  });
  await step('Tap the row with no document', async () => {
    await rows.nth(1).click();
    await expect(page.getByTestId('entry-issue-document')).toBeVisible();
  });
});


/** MUT-2387 review fix (ac69e6f62): Attach invoice from an entry's drawer opens beside it and the entry form stays. QA-added. */
test('Attach invoice on an entry with no document opens beside the entry and attaches', { tag: '@portal.income-documents.attach-from-entry' }, async ({ page, step }) => {
  const owed = receivable(1, { customerId: C1, gross: '300.00', title: 'Logo design', postingDate: '2026-12-05' });
  const api = world(DOCS, {
    receivables: [owed],
    incomeEntries: [{ source: 'owed', id: owed.id, number: 'CHG-2026-0043', title: 'Logo design', customerId: C1, client: 'Client 1', date: '2026-12-05', dueDate: '2099-12-31', overdue: false, amount: '300.00', left: '300.00', currency: 'ILS', state: 'TO_COLLECT', mark: 'TO_ATTACH' }],
  });
  const rows = page.getByTestId('income-document-row');
  const attach = page.getByRole('dialog', { name: 'Attach an invoice issued elsewhere' });
  await step('Open Income with Show without document on', async () => {
    await api.open(page, `${INCOME}?view=documents`, 'en');
    await page.getByRole('switch', { name: 'Show without document' }).click();
    await expect(rows).toHaveCount(5);
  });
  await step('Tap the row with no document and press Attach invoice', async () => {
    await rows.nth(1).click();
    await page.getByTestId('entry-attach-invoice').click();
    await expect(attach).toBeVisible();
  });
  await step('Choose the PDF and press Attach: the entry drawer is still open beneath', async () => {
    await page.getByTestId('external-file').setInputFiles(new URL('../../fixtures/invoicing/external-invoice.pdf', import.meta.url).pathname);
    await expect(attach.getByLabel('Invoice number')).toHaveValue('3381');
    await page.getByTestId('external-attach').click();
    expect(api.last('POST', /^\/v1\/issuing\/external-invoices$/)).toBeTruthy();
    await expect(attach).toHaveCount(0);
  });
});
