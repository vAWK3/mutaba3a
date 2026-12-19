import fs from 'node:fs';
import type { Download, Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office, signedOutServer } from '../../support/portal';
import { FakeApi, apiError, customerSummary, daysAfter, payment, project, receivable, todayInJerusalem, dmy } from '../../support/portalApi';

/**
 * MUT-9 (ADR-355): the client statement download. A button on the ledger card opens a drawer (`?statement=true`);
 * Download fetches the statement endpoint's pages, builds the CSV on the device and saves it. The in-memory API
 * (qa/support/portalApi.ts) answers the statement with the asked range, the way the server does; dates are relative to
 * today so the periods hold whenever this runs.
 */

const C1 = customer(0).id;
const today = todayInJerusalem();
const ago = (days: number) => daysAfter(today, -days);

/** The bytes of a saved download, and what they decode to with the BOM kept (so the BOM can be asserted). */
async function readDownload(download: Download) {
  const bytes = fs.readFileSync((await download.path())!);
  return { bytes, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) };
}
const hasBom = (bytes: Buffer) => bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;

/** One ILS summary block, plus a USD one when the client has both. */
function summaryFor(currencies: ('ILS' | 'USD')[]) {
  const base = customerSummary(C1, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', status: 'DUE', matters: [] });
  base.currencies = currencies.map((currency) => ({ ...base.currencies[0]!, currency }));
  return base;
}

/** MUT-665 (ADR-355 point 9): signed in, the one Statement drawer opens on a PDF format; the CSV is Spreadsheet. */
async function pickSpreadsheet(page: Page) {
  await page.getByRole('dialog', { name: 'Statement' }).getByRole('radio', { name: /Spreadsheet/ }).check();
}

async function openClient(page: Page, api: FakeApi, language: 'en' | 'ar' = 'en') {
  await api.open(page, `/p/${OFFICE_A}/clients/${C1}`, language);
  await expect(page.getByTestId('ledger-card')).toBeVisible();
}

test('A client’s statement for the chosen period downloads as one CSV with its movements and totals', { tag: '@portal.client-statement.export-csv' }, async ({ page, step }) => {
  const logo = project(1, C1, 'Logo redesign');
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    projects: [logo],
    customerSummaries: [summaryFor(['ILS'])],
    receivables: [
      receivable(1, { customerId: C1, projectId: logo.id, gross: '1200.00', postingDate: ago(20), title: 'Logo design' }),
      receivable(2, { customerId: C1, gross: '300.00', postingDate: ago(5), title: 'Business cards' }),
    ],
    payments: [payment(1, { customerId: C1, amount: '500.00', receivedOn: ago(10), number: 'PAY-0001' })],
  });

  await step('Open the client and choose Last 3 months', async () => {
    await openClient(page, api);
    await page.getByTestId('ledger-period').selectOption('quarter');
    await expect(page).toHaveURL(/period=quarter/);
    await expect(page.getByTestId('ledger-line')).toHaveCount(3);
    // 1,200 + 300 owed, 500 paid: 1,000.00 is what the card calls Balance
    await expect(page.getByTestId('ledger-closing')).toContainText('1,000.00');
  });

  await step('Press Statement and pick Spreadsheet: a drawer shows the client, the range and the currency', async () => {
    await page.getByRole('button', { name: 'Statement' }).click();
    await pickSpreadsheet(page);
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(/statement=true/);
    await expect(drawer).toContainText('Client 1');
    await expect(drawer).toContainText(' to ');
    await expect(drawer).toContainText('ILS');
  });

  await step('Download: one CSV is saved, with the movements and the totals the card shows', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^statement-Client-1-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.csv$/);
    const { bytes, text } = await readDownload(download);
    expect(hasBom(bytes)).toBe(true);
    expect(text).toContain('Statement,Client 1\r\n');
    expect(text).toContain('Currency,ILS\r\n');
    expect(text).toContain('Opening balance,,,,,,,0.00\r\n');
    expect(text).toContain(`${ago(20)},Accounts receivable,,Logo redesign,Logo design,1200.00,,1200.00\r\n`);
    expect(text).toContain(`${ago(10)},Cash receipts,PAY-0001,,Bank transfer,,500.00,`);
    expect(text).toContain(`${ago(5)},Accounts receivable,,,Business cards,300.00,,1000.00\r\n`);
    expect(text).toContain('Total,,,,,1500.00,500.00,1000.00\r\n');
  });

  await step('The drawer closes and the toast says it was downloaded', async () => {
    await expect(page.getByText('Statement downloaded.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).not.toHaveURL(/statement=true/);
    expect(api.last('GET', new RegExp(`^/v1/customers/${C1}/statement$`))?.query.get('currency')).toBe('ILS');
  });
});

test('A client who pays in two currencies gets one file with a block per currency and no mixed total', { tag: '@portal.client-statement.export-multicurrency' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [summaryFor(['ILS', 'USD'])],
    receivables: [
      receivable(1, { customerId: C1, gross: '1200.00', postingDate: ago(20) }),
      receivable(2, { customerId: C1, gross: '300.00', currency: 'USD', postingDate: ago(15) }),
    ],
    payments: [payment(1, { customerId: C1, amount: '500.00', receivedOn: ago(10) })],
  });

  await step('Open the client and press Statement, pick Spreadsheet: the drawer lists both currencies', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await pickSpreadsheet(page);
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await expect(drawer).toContainText('ILS');
    await expect(drawer).toContainText('USD');
  });

  await step('Download: an ILS block and a USD block, each with its own totals', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^statement-Client-1-all_\d{4}-\d{2}-\d{2}\.csv$/);
    const { text } = await readDownload(download);
    expect(text).toContain('Period,All movements\r\n');
    expect(text.indexOf('Currency,ILS')).toBeLessThan(text.indexOf('Currency,USD'));
    expect(text).toContain('Total,,,,,1200.00,500.00,700.00\r\n');
    expect(text).toContain('Total,,,,,300.00,0.00,300.00\r\n');
  });

  await step('Nothing adds a shekel to a dollar', async () => {
    const asked = api.calls('GET', new RegExp(`^/v1/customers/${C1}/statement$`)).filter((c) => c.query.get('order') === 'asc');
    expect(asked.map((c) => c.query.get('currency'))).toEqual(['ILS', 'USD']);
  });
});

test('A period with no movements still downloads a valid file with zero rows and zero totals', { tag: '@portal.client-statement.export-empty-range' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [summaryFor(['ILS'])],
    // older than the start of this month, whatever the day of the month
    receivables: [receivable(1, { customerId: C1, gross: '1200.00', postingDate: ago(45) })],
  });

  await step('Open the client and choose This month: no movements, the button stays', async () => {
    await openClient(page, api);
    await page.getByTestId('ledger-period').selectOption('month');
    await expect(page.getByTestId('ledger-empty')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Statement' })).toBeVisible();
  });

  await step('Download: opening balance, no rows, zero billed and received, balance equal to the opening', async () => {
    await page.getByRole('button', { name: 'Statement' }).click();
    await pickSpreadsheet(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Download' }).click()]);
    const { bytes, text } = await readDownload(download);
    expect(hasBom(bytes)).toBe(true);
    expect(text).toContain('Opening balance,,,,,,,1200.00\r\n');
    expect(text).toContain('Total,,,,,0.00,0.00,1200.00\r\n');
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2},(Accounts receivable|Cash receipts)/);
  });

  await step('No error is shown', async () => {
    await expect(page.getByText('Statement downloaded.')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test('An Arabic client and matter survive in the file, with Arabic headers and correct quoting', { tag: '@portal.client-statement.export-arabic' }, async ({ page, step }) => {
  const matter = project(1, C1, 'شعار, "الشركة"\nالجديد');
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    clientNames: ['نور الدين'],
    projects: [matter],
    customerSummaries: [summaryFor(['ILS'])],
    receivables: [receivable(1, { customerId: C1, projectId: matter.id, gross: '800.00', postingDate: ago(12), title: 'تصميم, "الهوية"' })],
  });

  await step('Open the client in Arabic, press كشف الحساب and pick جدول بيانات', async () => {
    await openClient(page, api, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByRole('button', { name: 'كشف الحساب' }).click();
    await expect(page.getByRole('dialog', { name: 'كشف حساب' })).toBeVisible();
    await page.getByRole('dialog', { name: 'كشف حساب' }).getByRole('radio', { name: /جدول بيانات/ }).check();
  });

  await step('Download: the Arabic name is in the file name and the headers are Arabic', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'كشف حساب' }).getByRole('button', { name: 'تحميل' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^statement-نور-الدين-all_\d{4}-\d{2}-\d{2}\.csv$/);
    const { bytes, text } = await readDownload(download);
    expect(hasBom(bytes)).toBe(true);
    expect(text).toContain('كشف حساب,نور الدين\r\n');
    expect(text).toContain('التاريخ,النوع,الرقم,الملف,التفاصيل,المبلغ المفوتَر,المقبوضات,الرصيد\r\n');
    // the matter's comma, quote and line break stay inside one quoted cell; the amounts and the date stay ASCII
    expect(text).toContain(`${ago(12)},الذمم المدينة,,"شعار, ""الشركة""\nالجديد","تصميم, ""الهوية""",800.00,,800.00\r\n`);
    expect(text).not.toMatch(/[٠-٩]/);
  });
});

test('Signed out, on this device, the same download works and nothing is sent to a server', { tag: '@portal.client-statement.export-local' }, async ({ page, step }) => {
  const server = await signedOutServer(page);

  await step('Open the Owed list signed out, add 900.00 owed by a new client, and record 400.00 on it', async () => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income', exact: true }).click();
    await page.getByRole('button', { name: '+ Add income' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'New income' });
    await drawer.getByRole('radio', { name: 'Owed' }).click();
    await drawer.getByLabel('Amount').fill('900');
    const client = drawer.getByLabel('Client');
    await client.fill('Ramallah Bakery');
    await drawer.getByRole('option', { name: /Add client.*Ramallah Bakery/ }).click();
    await page.getByRole('dialog', { name: 'Add a client' }).getByRole('button', { name: 'Add', exact: true }).click();
    await drawer.getByLabel('What was it for?').fill('Menu design');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toBeHidden();
    const row = page.getByRole('table', { name: 'Owed' }).getByRole('row', { name: /Ramallah Bakery/ });
    await row.getByRole('button', { name: /^Record payment for Ramallah Bakery/ }).click();
    const pay = page.getByRole('dialog', { name: /Record payment/ });
    await pay.getByLabel('Amount (ILS)').fill('400');
    await pay.getByRole('button', { name: 'Record payment' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(row).toContainText('Partly received');
  });

  await step('Open the client and press Statement: signed out, only the spreadsheet', async () => {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Customers' }).click();
    await page.getByRole('link', { name: 'Ramallah Bakery' }).click();
    await expect(page.getByTestId('ledger-card')).toBeVisible();
    await page.getByRole('button', { name: 'Statement' }).click();
    await expect(page.getByRole('dialog', { name: 'Statement' })).toBeVisible();
    // MUT-665: the PDFs and the live link need the account; signed out the drawer has no format choice.
    await expect(page.getByRole('dialog', { name: 'Statement' }).getByRole('radiogroup')).toHaveCount(0);
  });

  await step('Download: the file is built on this device, with the charge, the payment and the totals', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^statement-Ramallah-Bakery-all_\d{4}-\d{2}-\d{2}\.csv$/);
    const { bytes, text } = await readDownload(download);
    expect(hasBom(bytes)).toBe(true);
    expect(text).toContain('Statement,Ramallah Bakery\r\n');
    expect(text).toContain('Accounts receivable');
    expect(text).toContain('Cash receipts');
    expect(text).toContain('Total,,,,,900.00,400.00,500.00\r\n');
  });

  await step('Nothing reached the server', async () => {
    expect(server.requests).toEqual([]);
  });
});

test('A statement that cannot be prepared says so, saves nothing, and a retry works', { tag: '@portal.client-statement.export-error' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [summaryFor(['ILS'])],
    receivables: [receivable(1, { customerId: C1, gross: '1200.00', postingDate: ago(20) })],
  });
  let saved = 0;
  page.on('download', () => (saved += 1));

  await step('Open the client and press Statement and pick Spreadsheet', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await pickSpreadsheet(page);
    await expect(page.getByRole('dialog', { name: 'Statement' })).toBeVisible();
  });

  await step('The statement request fails: a banner, the drawer stays, nothing is saved, Download is ready again', async () => {
    api.once('GET', new RegExp(`^/v1/customers/${C1}/statement$`), apiError(503, 'UNAVAILABLE'));
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await drawer.getByRole('button', { name: 'Download' }).click();
    await expect(drawer.getByRole('alert')).toContainText("Couldn't prepare the statement. Try again.");
    await expect(drawer.getByRole('button', { name: 'Download' })).toBeEnabled();
    expect(saved).toBe(0);
  });

  await step('Download again: the file is saved and the drawer closes', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Download' }).click()]);
    const { text } = await readDownload(download);
    expect(text).toContain('Total,,,,,1200.00,0.00,1200.00\r\n');
    await expect(page.getByText('Statement downloaded.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

// ---- MUT-665: the PDFs and the live statement link, from the same drawer (ADR-355 point 9) ----------------------

/** The PDF the portal opened: openPdf clicks a download link, so Playwright sees a download. */
async function openPdfFrom(page: Page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Open PDF' }).click()]);
  return download;
}

function statementClient(currencies: ('ILS' | 'USD')[] = ['ILS']) {
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [summaryFor(currencies)],
    receivables: [receivable(1, { customerId: C1, gross: '9400.00', postingDate: ago(20), title: 'Website' })],
    payments: [payment(1, { customerId: C1, amount: '4900.00', receivedOn: ago(10), number: 'PAY-0001' })],
  });
}

test('For the client: the PDF is made for the chosen period, currency, language and note, and opens', { tag: '@portal.client-statement.pdf-client' }, async ({ page, step }) => {
  const api = statementClient();

  await step('Open the client, choose Last 3 months and press Statement: For the client is picked', async () => {
    await openClient(page, api);
    await page.getByTestId('ledger-period').selectOption('quarter');
    await page.getByRole('button', { name: 'Statement' }).click();
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await expect(drawer.getByRole('radio', { name: /For the client/ })).toBeChecked();
    await expect(drawer.getByLabel('Currency')).toHaveValue('ILS');
    await expect(drawer.getByLabel('Statement language')).toHaveValue('en');
  });

  await step('Pick Hebrew, write a note, press Open PDF: the PDF opens and the drawer closes', async () => {
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await drawer.getByLabel('Statement language').selectOption('he');
    await drawer.getByLabel('Note to the client').fill('Thank you');
    const download = await openPdfFrom(page);
    expect(download.suggestedFilename()).toMatch(/^statement-Client-1-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.pdf$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await step('The server was asked for the client layout with the period, currency, language and note', async () => {
    const body = api.last('POST', new RegExp(`^/v1/customers/${C1}/statement/pdf$`))?.body as Record<string, string>;
    expect(body).toMatchObject({ layout: 'CLIENT', currency: 'ILS', language: 'he', note: 'Thank you' });
    expect(body.from).toMatch(/^\d{4}-\d{2}-01$/);
  });
});

test('For the accountant: the landscape PDF has no note and opens', { tag: '@portal.client-statement.pdf-accountant' }, async ({ page, step }) => {
  const api = statementClient(['ILS', 'USD']);

  await step('Open the client, press Statement and pick For the accountant: the note goes away', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await drawer.getByRole('radio', { name: /For the accountant/ }).check();
    await expect(drawer.getByLabel('Note to the client')).toHaveCount(0);
  });

  await step('Press Open PDF: the PDF opens', async () => {
    const download = await openPdfFrom(page);
    expect(download.suggestedFilename()).toMatch(/^statement-Client-1-all_\d{4}-\d{2}-\d{2}\.pdf$/);
  });

  await step('The server was asked for the accountant layout, with no note and no range', async () => {
    const body = api.last('POST', new RegExp(`^/v1/customers/${C1}/statement/pdf$`))?.body;
    expect(body).toEqual({ layout: 'ACCOUNTANT', currency: 'ILS', language: 'en' });
  });
});

test('The live link: create it, open the live statement, turn it off, and the page says it is no longer active', { tag: '@portal.client-statement.live-link' }, async ({ page, step }) => {
  const api = statementClient();

  await step('Open the client and press Statement: no active link', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await expect(page.getByRole('region', { name: 'Live statement link' })).toContainText('No active link');
  });

  await step('Create link: the link is on, and Copy link copies it', async () => {
    const section = page.getByRole('region', { name: 'Live statement link' });
    await section.getByRole('button', { name: 'Create link' }).click();
    await expect(section).toContainText('On');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await section.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByText('Link copied')).toBeVisible();
  });

  await step('Open the link: the live statement shows the client and the balance', async () => {
    const link = api.statementLinks[0]!;
    await page.goto(`/s#tok-${link.id}`);
    await expect(page.getByRole('heading', { name: 'Statement' })).toBeVisible();
    await expect(page.getByText('Client 1')).toBeVisible();
    await expect(page.getByText('4,500.00').first()).toBeVisible();
  });

  await step('Back on the client, turn the link off: it asks first, then the link is off with an Undo', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    const section = page.getByRole('region', { name: 'Live statement link' });
    await section.getByRole('button', { name: 'Turn off' }).click();
    await expect(section).toContainText('Turn off the link?');
    await section.getByRole('button', { name: 'Turn off' }).click();
    await expect(section).toContainText('No active link');
    await expect(page.getByText('Link turned off')).toBeVisible();
  });

  await step('Open the old link: the page says it is no longer active', async () => {
    await page.goto(`/s#tok-${api.statementLinks[0]!.id}`);
    await expect(page.getByRole('heading', { name: 'This statement link is no longer active' })).toBeVisible();
  });
});

// ---- MUT-665 round 2 (Basel, 2026-11-29): opening balance alone, the remembered format, the making wait, Undo's drain --

test('No movements but an opening balance: Open PDF works and prints that balance alone', { tag: '@portal.client-statement.pdf-opening-only' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [summaryFor(['ILS'])],
    // older than the start of this month, whatever the day of the month
    receivables: [receivable(1, { customerId: C1, gross: '1200.00', postingDate: ago(45) })],
  });

  await step('Open the client and choose This month: no movements', async () => {
    await openClient(page, api);
    await page.getByTestId('ledger-period').selectOption('month');
    await expect(page.getByTestId('ledger-empty')).toBeVisible();
  });

  await step('Press Statement: Open PDF is ready and nothing says the period is empty', async () => {
    await page.getByRole('button', { name: 'Statement' }).click();
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await expect(drawer.getByRole('radio', { name: /For the client/ })).toBeChecked();
    await expect(drawer.getByRole('button', { name: 'Open PDF' })).toBeEnabled();
    await expect(drawer.getByText('No movements in this period')).toHaveCount(0);
  });

  await step('Press Open PDF: the PDF opens for this month', async () => {
    const download = await openPdfFrom(page);
    expect(download.suggestedFilename()).toMatch(/^statement-Client-1-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.pdf$/);
    const body = api.last('POST', new RegExp(`^/v1/customers/${C1}/statement/pdf$`))?.body as Record<string, string>;
    expect(body).toMatchObject({ layout: 'CLIENT', currency: 'ILS' });
    expect(body.from).toMatch(/^\d{4}-\d{2}-01$/);
  });
});

test('No movements and no opening balance: Open PDF stays off and says so', { tag: '@portal.client-statement.pdf-empty-period' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [summaryFor(['ILS'])],
    // owed and paid in full before this month: nothing carries in
    receivables: [receivable(1, { customerId: C1, gross: '1200.00', postingDate: ago(45) })],
    payments: [payment(1, { customerId: C1, amount: '1200.00', receivedOn: ago(40) })],
  });

  await step('Open the client, choose This month and press Statement', async () => {
    await openClient(page, api);
    await page.getByTestId('ledger-period').selectOption('month');
    await expect(page.getByTestId('ledger-empty')).toBeVisible();
    await page.getByRole('button', { name: 'Statement' }).click();
  });

  await step('Open PDF is off with "No movements in this period"; nothing is asked of the server', async () => {
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await expect(drawer.getByText('No movements in this period')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Open PDF' })).toBeDisabled();
    expect(api.calls('POST', new RegExp(`^/v1/customers/${C1}/statement/pdf$`))).toHaveLength(0);
  });
});

test('The drawer opens on the format last used for this profile', { tag: '@portal.client-statement.pdf-remember-format' }, async ({ page, step }) => {
  const api = statementClient();

  await step('Open the client and press Statement: For the client is picked', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await expect(page.getByRole('dialog', { name: 'Statement' }).getByRole('radio', { name: /For the client/ })).toBeChecked();
  });

  await step('Pick For the accountant and press Open PDF', async () => {
    await page.getByRole('dialog', { name: 'Statement' }).getByRole('radio', { name: /For the accountant/ }).check();
    await openPdfFrom(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await step('Press Statement again: For the accountant is picked', async () => {
    await page.getByRole('button', { name: 'Statement' }).click();
    await expect(page.getByRole('dialog', { name: 'Statement' }).getByRole('radio', { name: /For the accountant/ })).toBeChecked();
  });

  await step('Pick Spreadsheet, reload the page and press Statement: Spreadsheet is picked', async () => {
    await page.getByRole('dialog', { name: 'Statement' }).getByRole('radio', { name: /Spreadsheet/ }).check();
    await page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Cancel' }).click();
    await page.reload();
    await expect(page.getByTestId('ledger-card')).toBeVisible();
    await page.getByRole('button', { name: 'Statement' }).click();
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await expect(drawer.getByRole('radio', { name: /Spreadsheet/ })).toBeChecked();
    await expect(drawer.getByRole('button', { name: 'Download' })).toBeVisible();
  });
});

test('A PDF that takes a while shows the making wait, then the still-making line, then opens', { tag: '@portal.client-statement.pdf-making-wait' }, async ({ page, step }) => {
  const api = statementClient();
  const release = api.hold('POST', new RegExp(`^/v1/customers/${C1}/statement/pdf$`));

  await step('Open the client, press Statement, then Open PDF while the server is slow', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Open PDF' }).click();
  });

  await step('The wait says "Making the statement…" with its bar, and Open PDF is busy', async () => {
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await expect(drawer.getByRole('status').filter({ hasText: 'Making the statement…' })).toBeVisible();
    await expect(drawer.locator('.hp-statement-making-bar')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Open PDF' })).toBeDisabled();
  });

  await step('After 3 seconds: "Long statement, still making it…"', async () => {
    await expect(page.getByRole('dialog', { name: 'Statement' }).getByText('Long statement, still making it…')).toBeVisible({ timeout: 5000 });
  });

  await step('The server answers: the PDF opens and the drawer closes', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), Promise.resolve(release())]);
    expect(download.suggestedFilename()).toMatch(/^statement-Client-1-all_\d{4}-\d{2}-\d{2}\.pdf$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test('Turning the link off offers Undo with a draining bar, and Undo brings the same link back', { tag: '@portal.client-statement.live-link-undo' }, async ({ page, step }) => {
  const api = statementClient();

  await step('Open the client, press Statement and Create link', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    const section = page.getByRole('region', { name: 'Live statement link' });
    await section.getByRole('button', { name: 'Create link' }).click();
    await expect(section).toContainText('On');
  });

  await step('Turn off, and Turn off again: "Link turned off" with Undo and a draining bar', async () => {
    const section = page.getByRole('region', { name: 'Live statement link' });
    await section.getByRole('button', { name: 'Turn off' }).click();
    await section.getByRole('button', { name: 'Turn off' }).click();
    await expect(section).toContainText('No active link');
    const toast = page.getByTestId('toast-live');
    await expect(toast).toContainText('Link turned off');
    await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect(toast.locator('.hp-toast-drain')).toBeVisible();
  });

  await step('Press Undo: the same link is on again', async () => {
    const id = api.statementLinks[0]!.id;
    await page.getByTestId('toast-live').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('region', { name: 'Live statement link' })).toContainText('On');
    expect(api.statementLinks).toHaveLength(1);
    expect(api.statementLinks[0]!.id).toBe(id);
    expect(api.statementLinks[0]!.revokedAt).toBeNull();
  });
});

// ---- MUT-803 (Basel's pick C + B, 2026-12-02): the drawer's own period -------------------------------------------------

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad2 = (n: number) => String(n).padStart(2, '0');
const lastDayOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

test('A past month: one tap in the drawer, both end days in the file and the day outside it left out', { tag: '@portal.client-statement.month' }, async ({ page, step }) => {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const last = m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
  const first = `${last.year}-${pad2(last.month)}-01`;
  const end = `${last.year}-${pad2(last.month)}-${pad2(lastDayOfMonth(last.year, last.month))}`;
  const before = daysAfter(first, -1);
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [summaryFor(['ILS'])],
    receivables: [
      receivable(1, { customerId: C1, gross: '100.00', postingDate: before, title: 'Before the month' }),
      receivable(2, { customerId: C1, gross: '200.00', postingDate: first, title: 'First day' }),
      receivable(3, { customerId: C1, gross: '300.00', postingDate: end, title: 'Last day' }),
    ],
  });

  await step('Open the client, press Statement and pick Spreadsheet', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await pickSpreadsheet(page);
  });

  await step('Pick last month in the grid: From and To are its first and last day', async () => {
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    if (last.year !== y) await drawer.getByRole('button', { name: 'Previous year' }).click();
    await drawer.getByRole('button', { name: MONTH_NAMES[last.month - 1]!, exact: true }).click();
    await expect(drawer.getByRole('textbox', { name: /^From\b/ })).toHaveValue(dmy(first));
    await expect(drawer.getByRole('textbox', { name: /^To\b/ })).toHaveValue(dmy(end));
  });

  await step('Download: the first and the last day are in the file, the day before is not', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toBe(`statement-Client-1-${first}_${end}.csv`);
    const { text } = await readDownload(download);
    expect(text).toContain(`${first},`);
    expect(text).toContain(`${end},`);
    expect(text).not.toContain(`${before},`);
  });
});

test('A range across years, edited to exact days, and a start after the end is refused', { tag: '@portal.client-statement.range-across-years' }, async ({ page, step }) => {
  const [y] = today.split('-').map(Number) as [number];
  const start = `${y - 1}-10-01`;
  const outside = `${y - 1}-09-30`;
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [summaryFor(['ILS'])],
    receivables: [
      receivable(1, { customerId: C1, gross: '100.00', postingDate: outside, title: 'Before the range' }),
      receivable(2, { customerId: C1, gross: '200.00', postingDate: start, title: 'First day' }),
      receivable(3, { customerId: C1, gross: '300.00', postingDate: today, title: 'Today' }),
    ],
  });

  await step('Open the client, press Statement, pick Spreadsheet and turn Range on', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await pickSpreadsheet(page);
    await page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Range' }).click();
  });

  await step('Pick this month, step back a year and pick October: From and To span two years', async () => {
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await drawer.getByRole('button', { name: MONTH_NAMES[Number(today.slice(5, 7)) - 1]!, exact: true }).click();
    await drawer.getByRole('button', { name: 'Previous year' }).click();
    await drawer.getByRole('button', { name: 'October', exact: true }).click();
    await expect(drawer.getByRole('textbox', { name: /^From\b/ })).toHaveValue(dmy(start));
    await expect(drawer.getByRole('textbox', { name: /^To\b/ })).toHaveValue(dmy(today));
  });

  await step('Download: both end days are in the file, the day before the range is not', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toBe(`statement-Client-1-${start}_${today}.csv`);
    const { text } = await readDownload(download);
    expect(text).toContain(`${start},`);
    expect(text).toContain(`${today},`);
    expect(text).not.toContain(`${outside},`);
  });

  await step('Edit From to a later day: the range follows it; From after To shows the error and Download is off', async () => {
    await page.getByRole('button', { name: 'Statement' }).click();
    await pickSpreadsheet(page);
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await drawer.getByRole('textbox', { name: /^From\b/ }).fill(`${y - 1}-10-15`);
    await expect(drawer.getByRole('alert')).toHaveCount(0);
    await drawer.getByRole('textbox', { name: /^From\b/ }).fill(daysAfter(today, 1));
    await expect(drawer.getByRole('alert')).toHaveText('Start is after end');
    await expect(drawer.getByRole('button', { name: 'Download' })).toBeDisabled();
  });
});

// ---- MUT-2276 (epic MUT-2274): Ways to pay on the live statement page -----------------------------------------------

const PAY_BANK = { kind: 'BANK_TRANSFER', bankCode: '12', bankName: null, branchCode: '600', accountNumber: '123456', holderName: 'Nour Studio', iban: null };
const PAY_PHONE = { kind: 'PHONE', phone: '052-123 4567' };
const PAY_OFFICE = { kind: 'OFFICE', address: '12 HaKarmel St', city: 'Haifa', hours: null };

test('The customer opens the link, sees the ways to pay, copies the account, opens Maps and calls', { tag: '@portal.client-statement.pay-methods' }, async ({ page, step }) => {
  const api = statementClient();
  api.publicPay = { methods: [PAY_BANK, PAY_PHONE, PAY_OFFICE] };

  await step('Open a statement link whose business offers bank transfer, phone and office: the Ways to pay section is under the balance', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await page.getByRole('region', { name: 'Live statement link' }).getByRole('button', { name: 'Create link' }).click();
    await page.goto(`/s#tok-${api.statementLinks[0]!.id}`);
    const section = page.getByRole('region', { name: 'Ways to pay' });
    await expect(section).toBeVisible();
    await expect(section.getByRole('heading', { level: 3 })).toHaveText(['Bank transfer', 'Phone', 'Office']);
  });

  await step('Press Ways to pay at the top: the page scrolls to the section', async () => {
    await page.getByRole('button', { name: 'Ways to pay ↓' }).click();
    await expect(page.getByRole('region', { name: 'Ways to pay' })).toBeInViewport();
  });

  await step('Press Copy on the account number: the button shows a check and the number is on the clipboard', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const copy = page.getByRole('button', { name: 'Copy account number' });
    await copy.click();
    await expect(copy).toContainText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('123456');
  });

  await step('Open in Maps points at Google Maps in a new tab, and Call is a tel link', async () => {
    const maps = page.getByRole('link', { name: 'Open in Maps' });
    await expect(maps).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
    await expect(maps).toHaveAttribute('target', '_blank');
    await expect(page.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:0521234567');
  });

  await step('The page reported its open and the copy through the beacon', async () => {
    expect(api.payEvents).toContainEqual(expect.objectContaining({ event: 'opened' }));
    expect(api.payEvents).toContainEqual(expect.objectContaining({ event: 'used', method: 'bank', action: 'copy' }));
  });
});

test('A link with no ways to pay shows no section and no button', { tag: '@portal.client-statement.pay-methods-none' }, async ({ page, step }) => {
  const api = statementClient();
  api.publicPay = null;

  await step('Open a statement link whose business set nothing up: the statement shows, with no Ways to pay', async () => {
    await openClient(page, api);
    await page.getByRole('button', { name: 'Statement' }).click();
    await page.getByRole('region', { name: 'Live statement link' }).getByRole('button', { name: 'Create link' }).click();
    await page.goto(`/s#tok-${api.statementLinks[0]!.id}`);
    await expect(page.getByRole('heading', { name: 'Statement' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Ways to pay' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Ways to pay/ })).toHaveCount(0);
    expect(api.payEvents).toEqual([]);
  });
});
