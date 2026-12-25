import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, type StubIssuedSeed } from '../../support/portalApi';

/**
 * MUT-1585: the issued documents list (Income › Documents): state chips with counts (MUT-1594), search, sort and month
 * (MUT-1596), the document beside the list (MUT-1593), bulk send and the zip (MUT-1595), the empty page.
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

const rows = (page: import('@playwright/test').Page) => page.getByTestId('issued-row');
const numbers = async (page: import('@playwright/test').Page) => (await rows(page).locator('a.hp-issued-doc').allInnerTexts()).map((t) => t.trim().replace(/^.*?(\d{4})$/, '$1'));
/** Income of the new navigation: one row per document, with its own tick. */
const incomeRows = (page: import('@playwright/test').Page) => page.getByTestId('income-row');
const chip = (page: import('@playwright/test').Page, name: string) => page.getByTestId(`issued-chip-${name}`);

test('the state chips carry their counts and narrow the list; Not sent combines with any of them', { tag: '@portal.documents-list.chips' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);

  await step('Open Documents on a profile with six documents', async () => {
    await api.open(page, LIST);
    await expect(rows(page)).toHaveCount(6);
  });

  await step('Read the chips and each row’s state and delivery', async () => {
    await expect(chip(page, 'all')).toHaveText('All 6');
    await expect(chip(page, 'unpaid')).toHaveText('Unpaid 3');
    await expect(chip(page, 'overdue')).toHaveText('Overdue 1');
    await expect(chip(page, 'paid')).toHaveText('Paid 2');
    await expect(chip(page, 'cancelled')).toHaveText('Cancelled 1');
    await expect(chip(page, 'not-sent')).toHaveText('Not sent 3');
    await expect(page.getByTestId('issued-status')).toHaveCount(6);
    await expect(page.getByTestId('issued-delivery')).toHaveCount(6);
    await expect(rows(page).filter({ hasText: '1006' }).getByTestId('issued-status')).toHaveText(/^Overdue · \d+ days?$/);
    await expect(rows(page).filter({ hasText: '1006' }).getByTestId('issued-delivery')).toHaveText('Sent');
    await expect(rows(page).filter({ hasText: '1003' }).getByTestId('issued-delivery')).toHaveText('Shared');
  });

  await step('Choose Unpaid, then Overdue, then Paid, then Cancelled', async () => {
    await chip(page, 'unpaid').click();
    await expect(chip(page, 'unpaid')).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/state=unpaid/);
    await expect(rows(page)).toHaveCount(3);
    await chip(page, 'overdue').click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('1006');
    await chip(page, 'paid').click();
    await expect(rows(page)).toHaveCount(2);
    await chip(page, 'cancelled').click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('1002');
  });

  await step('Choose Unpaid and turn on Not sent', async () => {
    await chip(page, 'unpaid').click();
    await chip(page, 'not-sent').click();
    await expect(chip(page, 'not-sent')).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/notSent=true/);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).filter({ hasText: '1007' })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: '1005' })).toHaveCount(1);
  });

  await step('Reload the page', async () => {
    await page.reload();
    await expect(chip(page, 'unpaid')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip(page, 'not-sent')).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(2);
  });
});

test('search by number or client, sort by date or amount, and narrow to a month', { tag: '@portal.documents-list.search-sort-month' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);
  const amountHeader = page.getByTestId('issued-sort-amount');
  const dateHeader = page.getByTestId('issued-sort-date');

  await step('Open Documents on a profile with six documents', async () => {
    await api.open(page, LIST);
    await expect(rows(page)).toHaveCount(6);
  });

  await step('Search for a client’s name, then a document number', async () => {
    const search = page.getByTestId('issued-toolbar').getByRole('textbox', { name: 'Search' });
    await search.fill('Client 2');
    await expect(rows(page)).toHaveCount(2);
    await search.fill('1004');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Tax invoice/receipt 1004');
  });

  await step('Search for words that match nothing, then Clear filters', async () => {
    await page.getByTestId('issued-toolbar').getByRole('textbox', { name: 'Search' }).fill('zzz');
    await expect(page.getByTestId('issued-no-match')).toContainText('No documents match');
    await page.getByTestId('issued-no-match').getByRole('button', { name: 'Clear filters' }).click();
    await expect(rows(page)).toHaveCount(6);
  });

  await step('Click the Amount header twice', async () => {
    await amountHeader.click();
    await expect(amountHeader.locator('[data-sort-icon="descending"]')).toBeVisible();
    expect((await numbers(page))[0]).toBe('1006');
    await amountHeader.click();
    await expect(amountHeader.locator('[data-sort-icon="ascending"]')).toBeVisible();
    await expect(page.getByTestId('issued-sort')).toHaveValue('amount_asc');
    expect((await numbers(page))[0]).toBe('1003');
  });

  await step('Narrow the window to 700 px and choose Oldest first in the Sort menu', async () => {
    await page.setViewportSize({ width: 700, height: 900 });
    await page.getByTestId('issued-sort').selectOption({ label: 'Oldest first' });
    await expect(dateHeader.locator('[data-sort-icon="ascending"]')).toBeVisible();
    expect((await numbers(page))[0]).toBe('1002');
  });

  await step('Choose November 2026 in the Month menu', async () => {
    await page.getByTestId('issued-month').selectOption({ label: 'November 2026' });
    await expect(page).toHaveURL(/month=2026-11/);
    await expect(rows(page)).toHaveCount(4);
    await expect(rows(page).filter({ hasText: '1007' })).toHaveCount(0);
  });
});

test('a document opens beside the list, with previous and next, and the list keeps its place', { tag: '@portal.documents-list.side-panel' }, async ({ page, step }) => {
  const api = world();
  await page.clock.setFixedTime(DAY);
  const panel = page.getByTestId('issued-panel');

  await step('Open Documents with the Unpaid chip on', async () => {
    await api.open(page, `${LIST}&state=unpaid`);
    await expect(rows(page)).toHaveCount(3);
  });

  await step('Click a document’s row', async () => {
    await rows(page).filter({ hasText: '1006' }).locator('td').nth(2).click();
    await expect(panel).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Tax invoice 1006').first()).toBeVisible();
    await expect(page).toHaveURL(/doc=/);
    await expect(rows(page).filter({ hasText: '1006' })).toHaveAttribute('aria-selected', 'true');
  });

  await step('Choose Next document, then Previous document', async () => {
    await page.getByTestId('issued-panel-next').click();
    await expect(page.getByRole('dialog').getByText('Tax invoice 1005').first()).toBeVisible();
    await expect(page.getByTestId('issued-panel-next')).toBeDisabled();
    await page.getByTestId('issued-panel-prev').click();
    await page.getByTestId('issued-panel-prev').click();
    await expect(page.getByRole('dialog').getByText('Tax invoice 1007').first()).toBeVisible();
    await expect(page.getByTestId('issued-panel-prev')).toBeDisabled();
  });

  await step('Close the panel', async () => {
    await page.getByRole('button', { name: 'Close' }).first().click();
    await expect(panel).toBeHidden();
    await expect(page).not.toHaveURL(/doc=/);
    await expect(page).toHaveURL(/state=unpaid/);
    await expect(rows(page)).toHaveCount(3);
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

test('a profile with no documents shows the drawing and Issue a document', { tag: '@portal.documents-list.empty' }, async ({ page, step }) => {
  const api = world([]);

  await step('Open Documents on a profile that has issued nothing', async () => {
    await api.open(page, LIST);
    const empty = page.getByTestId('issued-empty');
    await expect(empty).toBeVisible();
    await expect(empty.locator('[data-scene="documents-empty"]')).toBeVisible();
    await expect(empty.locator('[data-placeholder]')).toHaveCount(0);
    await expect(empty).toContainText('No documents yet');
    await expect(empty.getByRole('button', { name: 'Issue a document' })).toBeVisible();
    await expect(page.getByTestId('issued-table')).toHaveCount(0);
  });
});
