import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, type StubIssuedSeed } from '../../support/portalApi';

/**
 * MUT-1585's documents list as Income now is (MUT-2539, MUT-2595): the states, search and From/To, the document beside the
 * list, bulk send and the zip, the empty page.
 */
const DAY = '2026-12-11T09:00:00+02:00';
const LIST = `/p/${OFFICE_A}/owed?view=documents`;
const [C1, C2, C3] = [customer(0).id, customer(1).id, customer(2).id];

const DOCS: StubIssuedSeed[] = [
  { docType: 'TAX_INVOICE', number: 1007, customerId: C1, customerName: 'Client 1', gross: '1180.00', documentDate: '2026-12-08', settlement: 'OPEN', dueDate: '2026-12-31', delivery: 'NOT_SENT' },
  { docType: 'TAX_INVOICE', number: 1006, customerId: C2, customerName: 'Client 2', gross: '2360.00', documentDate: '2026-12-02', settlement: 'OPEN', dueDate: '2026-12-01', overdue: true, delivery: 'SENT', to: 'client2@example.com' },
  { docType: 'TAX_INVOICE', number: 1005, customerId: C3, customerName: 'Client 3', gross: '590.00', documentDate: '2026-11-25', settlement: 'PARTLY_PAID', outstanding: '300.00', dueDate: '2026-12-20', delivery: 'NOT_SENT', noEmail: true },
  { docType: 'TAX_INVOICE_RECEIPT', number: 1004, customerId: C1, customerName: 'Client 1', gross: '826.00', documentDate: '2026-11-20', settlement: 'PAID', delivery: 'SENT', to: 'client1@example.com' },
  { docType: 'RECEIPT', number: 1003, customerId: C2, customerName: 'Client 2', gross: '500.00', documentDate: '2026-11-14', settlement: 'PAID', delivery: 'SHARED' },
  { docType: 'TAX_INVOICE', number: 1002, customerId: C3, customerName: 'Client 3', gross: '1770.00', documentDate: '2026-11-03', settlement: 'CANCELLED', delivery: 'NOT_SENT' },
];

const world = (docs: StubIssuedSeed[] = DOCS) =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 3,
    today: '2026-12-11',
    invoicing: 'ready',
    issuedDocs: { [OFFICE_A]: docs },
    documentFeatures: { send: true },
  });

/** Income of the new navigation: one row per document, with its own tick. */
const incomeRows = (page: import('@playwright/test').Page) => page.getByTestId('income-row');

// ADR-603 (MUT-2073) put one State filter where the chips were; ADR-763 (MUT-2539) made Income one list.
test('Income’s states narrow the documents; Late and Not sent combine with them', { tag: '@portal.documents-list.chips' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);
  const row = (n: string) => incomeRows(page).filter({ hasText: n });

  await step('Open Income on a profile with six documents', async () => {
    await api.open(page, LIST);
    await expect(incomeRows(page)).toHaveCount(5);
    await expect(page.getByRole('tab')).toHaveText(['All', 'To collect', 'Collected', 'To issue', 'Written off', 'Reversed']);
  });

  await step('Read each row’s state', async () => {
    await expect(row('1006')).toContainText('10 days late');
    await expect(row('1005')).toContainText('Partly collected');
    await expect(row('1004')).toContainText('Collected');
    await expect(row('1002')).toContainText('Cancelled by credit note');
  });

  await step('Choose To collect, then Late', async () => {
    await page.getByRole('tab', { name: 'To collect' }).click();
    await expect(page).toHaveURL(/state=to-collect/);
    await expect(incomeRows(page)).toHaveCount(3);
    await page.getByTestId('income-filter-late').click();
    await expect(incomeRows(page)).toHaveCount(1);
    await expect(row('1006')).toHaveCount(1);
  });

  await step('Turn Late off and turn on Not sent', async () => {
    await page.getByTestId('income-filter-late').click();
    await page.getByTestId('income-filter-not-sent').click();
    await expect(page).toHaveURL(/notSent=true/);
    await expect(incomeRows(page)).toHaveCount(2);
    await expect(row('1007')).toHaveCount(1);
    await expect(row('1005')).toHaveCount(1);
  });

  await step('Reload the page', async () => {
    await page.reload();
    await expect(page.getByRole('tab', { name: 'To collect' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('income-filter-not-sent')).toHaveAttribute('aria-pressed', 'true');
    await expect(incomeRows(page)).toHaveCount(2);
  });
});

// MUT-2595 (Basel, 2026-12-27): Income has no sort, month menu or previous/next; search, From/To and the filters stay.
test('search by number or client, and narrow to a month with From and To', { tag: '@portal.documents-list.search-sort-month' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);
  const search = page.getByPlaceholder('Search income');

  await step('Open Income on a profile with six documents', async () => {
    await api.open(page, LIST);
    await expect(incomeRows(page)).toHaveCount(5);
  });

  await step('Search for a client’s name, then a document number', async () => {
    await search.fill('Client 2');
    await expect(incomeRows(page)).toHaveCount(2);
    await search.fill('1004');
    await expect(incomeRows(page)).toHaveCount(1);
    await expect(incomeRows(page).first()).toContainText('1004');
  });

  await step('Search for words that match nothing, then Clear filters', async () => {
    await search.fill('zzz');
    await expect(incomeRows(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(incomeRows(page)).toHaveCount(5);
  });

  await step('Narrow to November 2026 with From and To', async () => {
    await page.getByLabel('From').fill('01/11/2026');
    await page.getByLabel('From').press('Tab');
    await page.getByLabel('To', { exact: true }).fill('30/11/2026');
    await page.getByLabel('To', { exact: true }).press('Tab');
    await expect(page).toHaveURL(/from=2026-11-01/);
    await expect(page).toHaveURL(/to=2026-11-30/);
    await expect(incomeRows(page).filter({ hasText: '1007' })).toHaveCount(0);
    await expect(incomeRows(page).filter({ hasText: '1004' })).toHaveCount(1);
  });
});

test('a document opens beside the list, and the list keeps its filter', { tag: '@portal.documents-list.side-panel' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);
  const panel = page.getByTestId('issued-panel');

  await step('Open Income on To collect', async () => {
    await api.open(page, `${LIST}&state=to-collect`);
    await expect(incomeRows(page)).toHaveCount(3);
  });

  await step('Click a document’s row', async () => {
    await incomeRows(page).filter({ hasText: '1006' }).locator('button.hp-idoc-row').click();
    await expect(panel).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Tax invoice 1006').first()).toBeVisible();
    await expect(page).toHaveURL(/doc=/);
  });

  await step('Close the panel', async () => {
    await page.getByRole('button', { name: 'Close' }).first().click();
    await expect(panel).toBeHidden();
    await expect(page).not.toHaveURL(/doc=/);
    await expect(page).toHaveURL(/state=to-collect/);
    await expect(incomeRows(page)).toHaveCount(3);
  });
});

test('select documents and send them together; the plan names what is skipped and what was sent before', { tag: '@portal.documents-list.bulk-send' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);
  const row = (n: string) => incomeRows(page).filter({ hasText: n });

  await step('Open Documents with document sending on', async () => {
    await api.open(page, LIST);
    await expect(incomeRows(page)).toHaveCount(5);
  });

  await step('Tick three documents: one never sent, one sent before, one whose client has no email', async () => {
    await row('1007').getByTestId('income-pick').check();
    await row('1006').getByTestId('income-pick').check();
    await row('1005').getByTestId('income-pick').check();
    const bar = page.getByTestId('issued-selbar');
    await expect(bar).toContainText('3 selected');
    await expect(bar.getByTestId('issued-download')).toBeVisible();
  });

  await step('Choose Send 3', async () => {
    await page.getByTestId('issued-send').click();
    await expect(page.getByRole('dialog', { name: 'Send 3 documents' })).toBeVisible();
  });

  await step('Read the plan, then choose Send 2, skip 1', async () => {
    await expect(page.getByTestId('bulk-skip-line')).toHaveText('1 skipped: 1 no email');
    await expect(page.getByTestId('bulk-sent-one')).toContainText('Tax invoice 1006 already sent to client2@example.com');
    await page.getByTestId('bulk-confirm').click();
    await expect(page.getByTestId('bulk-result')).toBeVisible();
  });

  await step('Read the result and choose Show them', async () => {
    await expect(page.getByTestId('bulk-result')).toContainText('2 sent');
    await expect(page.getByTestId('bulk-result')).toContainText('1 skipped');
    await page.getByTestId('bulk-show-skipped').click();
    await expect(page.getByTestId('issued-selbar')).toContainText('1 selected');
    await expect(row('1005').getByTestId('income-pick')).toBeChecked();
  });

  await step('Press Not sent: only the one left out is still unsent', async () => {
    await page.getByTestId('income-filter-not-sent').click();
    // What was never sent: the one left out, and the cancelled 1002; the two that went are gone from here
    await expect(incomeRows(page)).toHaveCount(2);
    await expect(row('1005')).toHaveCount(1);
    await expect(row('1007')).toHaveCount(0);
    await expect(row('1006')).toHaveCount(0);
    expect(api.bulkSends.filter((s) => !s.dryRun)).toHaveLength(1);
  });
});

test('download the selected documents as one zip, or every document the list holds', { tag: '@portal.documents-list.zip' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);

  await step('Open Documents', async () => {
    await api.open(page, LIST);
    await expect(incomeRows(page)).toHaveCount(5);
  });

  await step('Tick the first row and choose Download', async () => {
    await incomeRows(page).first().getByTestId('income-pick').check();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('issued-download').click()]);
    expect(download.suggestedFilename()).toBe('mtb3a-documents-1.zip');
  });

  await step('Tick all documents and choose Download', async () => {
    await page.getByTestId('income-pick-all').click();
    await expect(page.getByTestId('issued-selbar')).toContainText('5 selected');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('issued-download').click()]);
    expect(download.suggestedFilename()).toBe('mtb3a-documents-5.zip');
  });
});

test('a profile with no income shows the drawing and Issue a document', { tag: '@portal.documents-list.empty' }, async ({ page, step }) => {
  const api = world([]);

  await step('Open Income on a profile that has issued nothing', async () => {
    await api.open(page, LIST);
    await expect(page.locator('[data-scene="documents-empty"]')).toBeVisible();
    await expect(page.getByText('No income yet.')).toBeVisible();
    await expect(page.getByTestId('income-empty-issue')).toBeVisible();
    await expect(incomeRows(page)).toHaveCount(0);
  });
});
