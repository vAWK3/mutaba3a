import fs from 'node:fs';
import type { Page } from '@playwright/test';
import JSZip from 'jszip';
import { test, expect } from '../../support/qa';
import { MODE_KEY, OFFICE_A, customer, office, signedOutServer } from '../../support/portal';
import { FakeApi, payment } from '../../support/portalApi';
import { openYou, youRow } from '../../support/you';

/**
 * The portal signed out, on this device (MUT-286, ADR-097). Nothing is
 * stubbed but the server's one answer: every /v1 request is a 401, as the API
 * gives with nobody signed in. Everything else is the real local backend, the
 * server's own routes running in the page over this browser's IndexedDB.
 */

async function openPayments(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Sections', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income', exact: true }).click();
  await page.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Received' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
}

async function addReceived(page: Page, amount: string) {
  await page.getByRole('button', { name: '+ Add income' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'New income' });
  await drawer.getByRole('radio', { name: 'Received' }).click();
  await drawer.getByLabel('Amount').fill(amount);
  await drawer.getByRole('button', { name: 'Save income' }).click();
  await expect(drawer).toBeHidden();
}

const paymentsTable = (page: Page) => page.getByRole('table', { name: 'Money in' });

/** Clear this site's data: both local databases (records and, since MUT-287, receipt files), from a same-origin page that doesn't run the app, so nothing holds them open. */
async function clearSiteData(page: Page) {
  const script = await page.locator('script[type="module"]').first().getAttribute('src');
  await page.goto(script ?? '/');
  await page.evaluate(() =>
    Promise.all(
      ['mut-local', 'mut-local-blobs'].map(
        (name) =>
          new Promise<void>((resolve, reject) => {
            const request = indexedDB.deleteDatabase(name);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
          }),
      ),
    ),
  );
}

/** PUBLIC_FX_PATH (src/hosted/local/fxSource.ts): the one request signed-out mode sends for the ≈ line. */
/** hosted.expenses.drawer.receipts.downloadFailed (src/hosted/i18n/en.json). */
const DOWNLOAD_FAILED = "Couldn't prepare the download. Try again.";
const PUBLIC_FX = '**/v1/public/fx-rates';
/** FX_MEMORY_KEY (src/hosted/local/fxSource.ts): the last public snapshot this device read, reused for an hour. */
const FX_MEMORY_KEY = 'mut-local-fx';
// Dated yesterday: the local backend refuses a snapshot older than MAX_RATE_AGE_DAYS, so a fixed date goes stale.
const RATE_DAY = new Date(Date.now() - 24 * 60 * 60 * 1000);
const PUBLIC_FX_SNAPSHOT = { rateDate: RATE_DAY.toISOString().slice(0, 10), perEur: { USD: 1.1208, ILS: 3.4769 }, fetchedAt: new Date().toISOString(), source: 'live' };

/** One of the four destinations (MUT-424): its page is titled with the tab's word. */
async function openSection(page: Page, destination: 'Income' | 'Expenses' | 'Customers') {
  await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: destination }).click();
  await expect(page.getByRole('heading', { level: 1, name: destination === 'Customers' ? 'Clients' : destination })).toBeVisible();
}

/** MUT-1430: a row of the ✦ Special menu (Currency exchange, Events). */
async function openSpecial(page: Page, row: string) {
  await page.getByRole('button', { name: 'Special features' }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${row}`) }).click();
}

/** Documents is Income's last tab (MUT-1430). */
async function openDocuments(page: Page) {
  await openSection(page, 'Income');
  await page.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Documents' }).click();
  await expect(page.getByRole('heading', { name: 'Issued documents' }).or(page.getByRole('heading', { name: 'No documents on this profile yet' })).or(page.getByRole('table', { name: 'Documents' }))).toBeVisible();
}

/** Record an expense from the Expenses list. The first real category: a local person's categories are seeded in its language. */
async function recordExpense(page: Page, { amount, title, currency }: { amount: string; title: string; currency?: string }) {
  await page.getByRole('button', { name: 'Record expense' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  await drawer.getByLabel('Amount').fill(amount);
  if (currency) await drawer.getByLabel('Currency').selectOption(currency);
  await drawer.getByLabel('Category').selectOption({ index: 1 });
  await drawer.getByLabel('Title').fill(title);
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: new RegExp(title) })).toBeVisible();
}

test('A first visit chooses this device on the welcome and opens the app in Arabic, with nothing sent but one check', { tag: '@portal.local.first-visit' }, async ({ page, step }) => {
  const server = await signedOutServer(page, null, null);

  await step('Open the portal for the first time, with nobody signed in, and choose this device on the welcome (MUT-513)', async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'جرّبها على هذا الجهاز' }).click();
    await expect(page.getByRole('navigation', { name: 'الأقسام' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'الرئيسية' })).toBeVisible();
    await expect(page.getByLabel('البريد الإلكتروني')).toHaveCount(0);
  });

  await step('The nav has home and the same four destinations as signed in (MUT-424, MUT-657)', async () => {
    const links = page.getByRole('navigation', { name: 'الأقسام' }).getByRole('link');
    await expect(links).toHaveText(['الرئيسية', 'الدخل', 'المصاريف', 'الزبائن']);
  });

  await step('Settings is this device\'s: the language first, Sign in, then Privacy, About and Help, nothing that needs an account (MUT-1577)', async () => {
    await openYou(page, 'app');
    const list = page.locator('nav.hp-settings-list');
    await expect(list.getByRole('radiogroup')).toBeVisible();
    await expect(list).toContainText('على هذا الجهاز');
    await expect(list.getByRole('button', { name: 'تسجيل الدخول' })).toBeVisible();
    await expect(list.locator('a')).toHaveCount(3);
    for (const group of ['privacy', 'about', 'help']) await expect(list.locator(`a[href*="/settings/${group}"]`)).toBeVisible();
    await expect(list.locator('a[href*="/settings/security"], a[href*="/settings/plan"], a[href*="/settings/end"]')).toHaveCount(0);
  });

  await step('Only the first-visit check reached the server', async () => {
    expect(server.requests).toEqual(['GET /v1/me']);
  });
});

test('Money received signed out is still there after a reload, and nothing is sent', { tag: '@portal.local.received-persists' }, async ({ page, step }) => {
  const server = await signedOutServer(page);

  await step('Open Payments signed out', async () => {
    await openPayments(page);
  });

  await step('Add 250.00 received', async () => {
    await addReceived(page, '250.00');
    await expect(paymentsTable(page)).toContainText('250.00');
  });

  const profileUrl = page.url();
  await step('Reload: the payment is still there, on the same profile', async () => {
    await page.reload();
    await expect(paymentsTable(page)).toContainText('250.00');
    expect(page.url()).toBe(profileUrl);
  });

  await step('Nothing reached the server (this browser chose this device already, MUT-513)', async () => {
    expect(server.requests).toEqual([]);
  });
});

test('Signed out, add a client from the picker, record money owed and part of it paid, reload, and both are there', { tag: '@portal.local.owed-part-paid' }, async ({ page, step }) => {
  const server = await signedOutServer(page);
  const table = page.getByRole('table', { name: 'Owed' });
  const row = () => table.getByRole('row', { name: /Ramallah Bakery/ });

  await step('Open the Owed list signed out', async () => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
  });

  await step('Add 900.00 owed by a client nobody has yet: Add client: Ramallah Bakery', async () => {
    await page.getByRole('button', { name: '+ Add income' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'New income' });
    await drawer.getByRole('radio', { name: 'Owed' }).click();
    await drawer.getByLabel('Amount').fill('900');
    const client = drawer.getByLabel('Client');
    await client.fill('Ramallah Bakery');
    await drawer.getByRole('option', { name: /Add client.*Ramallah Bakery/ }).click();
    await page.getByRole('dialog', { name: 'Add a client' }).getByRole('button', { name: 'Add', exact: true }).click();
    await expect(client).toHaveValue('Ramallah Bakery');
    await drawer.getByLabel('What was it for?').fill('Menu design');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toBeHidden();
    await expect(row()).toContainText('900.00');
  });

  await step('Record a payment of 400.00 on it: Partly received, 500.00 still owed', async () => {
    await row().getByRole('button', { name: /^Record payment for Ramallah Bakery/ }).click();
    const drawer = page.getByRole('dialog', { name: /Record payment/ });
    await drawer.getByLabel('Amount (ILS)').fill('400');
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(row()).toContainText('Partly received');
    await expect(row().getByRole('button', { name: /^Record payment for Ramallah Bakery, remaining: .*500\.00/ })).toBeVisible();
  });

  await step('Reload: still Partly received with 500.00 owed, and Clients lists Ramallah Bakery', async () => {
    await page.reload();
    await expect(row()).toContainText('Partly received');
    await expect(row().getByRole('button', { name: /remaining: .*500\.00/ })).toBeVisible();
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Customers' }).click();
    await expect(page.getByRole('main')).toContainText('Ramallah Bakery');
  });

  await step('Nothing reached the server (this browser chose this device already, MUT-513)', async () => {
    expect(server.requests).toEqual([]);
  });
});

test('Signed out, add a client and a project from the pickers, record money owed on the project, reload, and both are there', { tag: '@portal.local.matter-owed' }, async ({ page, step }) => {
  const server = await signedOutServer(page);
  const table = page.getByRole('table', { name: 'Owed' });
  const row = () => table.getByRole('row', { name: /Ramallah Bakery/ });

  await step('Open the Owed list signed out', async () => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
  });

  await step('Add income, Owed, 900.00, Add client: Ramallah Bakery', async () => {
    await page.getByRole('button', { name: '+ Add income' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'New income' });
    await drawer.getByRole('radio', { name: 'Owed' }).click();
    await drawer.getByLabel('Amount').fill('900');
    const client = drawer.getByLabel('Client');
    await client.fill('Ramallah Bakery');
    await drawer.getByRole('option', { name: /Add client.*Ramallah Bakery/ }).click();
    await page.getByRole('dialog', { name: 'Add a client' }).getByRole('button', { name: 'Add', exact: true }).click();
    await expect(client).toHaveValue('Ramallah Bakery');
  });

  await step('Under More details, type a project nobody has and press Enter on New project: Menu design', async () => {
    const drawer = page.getByRole('dialog', { name: 'New income' });
    await drawer.getByRole('button', { name: /More details/ }).click();
    const matter = drawer.getByLabel('Project (optional)');
    await matter.fill('Menu design');
    await expect(drawer.getByRole('option', { name: /New project.*Menu design/ })).toHaveAttribute('aria-selected', 'true');
    await matter.press('Enter');
    await expect(matter).toHaveValue('Menu design');
    // Saving the pick keeps the keyboard on the field (Apple design review A1)
    await expect(matter).toBeFocused();
  });

  await step('Save: the entry is listed under the client and the project', async () => {
    const drawer = page.getByRole('dialog', { name: 'New income' });
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toBeHidden();
    await expect(row()).toContainText('900.00');
    await expect(row()).toContainText('Menu design');
  });

  await step('Reload: the entry still names the client and the project', async () => {
    await page.reload();
    await expect(row()).toContainText('Menu design');
    await expect(row()).toContainText('900.00');
  });

  await step('Nothing reached the server (this browser chose this device already, MUT-513)', async () => {
    expect(server.requests).toEqual([]);
  });
});

test('Two tabs on this device see each other\'s saves', { tag: '@portal.local.two-tabs' }, async ({ page, step }) => {
  await signedOutServer(page);
  const other = await page.context().newPage();

  await step('Open Payments in two tabs', async () => {
    await openPayments(page);
    await openPayments(other);
  });

  await step('Add 10.00 received in the first tab: the second tab lists it without a reload', async () => {
    await addReceived(page, '10.00');
    await expect(paymentsTable(other)).toContainText('10.00');
  });

  await step('Add 20.00 received in the second tab: both tabs list both, numbered in turn', async () => {
    await addReceived(other, '20.00');
    for (const tab of [page, other]) {
      await expect(paymentsTable(tab)).toContainText('10.00');
      await expect(paymentsTable(tab)).toContainText('20.00');
      await expect(paymentsTable(tab)).toContainText(/PAY-\d{4}-0002/);
    }
  });
});

test('Download my records, clear the site\'s data, restore the file, and every record and receipt is back', { tag: '@portal.local.download-restore' }, async ({ page, step }) => {
  await signedOutServer(page);
  let file = '';

  await step('Add 75.00 received', async () => {
    await openPayments(page);
    await addReceived(page, '75.00');
    await expect(paymentsTable(page)).toContainText('75.00');
  });

  await step('Record an expense, Ink, with a PDF receipt', async () => {
    await openSection(page, 'Expenses');
    await recordExpense(page, { amount: '30.00', title: 'Ink' });
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Ink/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Edit expense' });
    await drawer.locator('input[type="file"]').setInputFiles({ name: 'ink.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ink') });
    await expect(drawer.getByRole('listitem').filter({ hasText: 'ink.pdf' })).toBeVisible();
    await drawer.getByRole('button', { name: 'Close' }).click();
  });

  await step('Open Your data and download my records', async () => {
    // MUT-1577: Your data is in Privacy & data; signed out there is no Sign-in & security group
    await openYou(page, 'privacy');
    await youRow(page, 'Your data').click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('dialog').getByRole('button', { name: 'Download my records' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^mtb3a-records-\d{4}-\d{2}-\d{2}\.zip$/);
    file = await download.path();
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    expect(JSON.parse(await zip.file('records.json')!.async('string')).kind).toBe('mutaba3a-local-records');
    const receipts = zip.file(/^receipts\//);
    expect(receipts).toHaveLength(1);
    expect(await receipts[0]!.async('string')).toBe('%PDF-1.4 ink');
  });

  await step('Clear this site\'s data, then open the portal again: the payment is gone', async () => {
    await clearSiteData(page);
    await openPayments(page);
    await expect(page.getByText('75.00')).toHaveCount(0);
  });

  await step('Restore the downloaded file and replace: the payment is back', async () => {
    // MUT-1577: Your data is in Privacy & data; signed out there is no Sign-in & security group
    await openYou(page, 'privacy');
    await youRow(page, 'Your data').click();
    await page.getByTestId('your-data-file').setInputFiles(file);
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Replace everything on this device with the 2 records in this file?');
    await confirm.getByRole('button', { name: 'Replace' }).click();
    await expect(page.getByText('Records restored.')).toBeVisible();
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income', exact: true }).click();
    await page.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Received' }).click();
    await expect(paymentsTable(page)).toContainText('75.00');
  });

  await step('The expense\'s receipt downloads again, byte for byte', async () => {
    await openSection(page, 'Expenses');
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Ink/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Edit expense' });
    const [download] = await Promise.all([page.waitForEvent('download'), drawer.getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toBe('ink.pdf');
    expect(fs.readFileSync(await download.path(), 'utf8')).toBe('%PDF-1.4 ink');
  });
});

test('When a signed-in session ends, the portal offers Sign in or Continue on this device', { tag: '@portal.local.session-expired' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    payments: [payment(1, { customerId: customer(0).id, amount: '400.00', number: 'PAY-0001' })],
  });

  await step('Open Payments signed in', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await expect(paymentsTable(page)).toContainText('PAY-0001');
  });

  await step('The session ends on the server; open Owed', async () => {
    api.signedIn = false;
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income' }).click();
  });

  await step('Sign-in says so and offers both doors; nothing switched by itself', async () => {
    await expect(page).toHaveURL(/\/sign-in\?/);
    await expect(page.getByRole('note')).toHaveText("You've been signed out. Sign in again to continue.");
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue on this device' })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), MODE_KEY)).toBe('remote');
  });

  await step('Continue on this device: this device\'s own app, with none of the account\'s figures', async () => {
    await page.getByRole('button', { name: 'Continue on this device' }).click();
    // The island is the person's Settings (MUT-1389, MUT-1577); this device's own profile is the chip's
    await expect(page.locator('.hp-island')).toHaveAttribute('aria-label', 'Settings');
    await expect(page.getByText('PAY-0001')).toHaveCount(0);
    await expect(page.getByText('Nour Studio')).toHaveCount(0);
  });
});

test('Signed out, record an expense, attach a PDF receipt, reload, and download it by its name', { tag: '@portal.local.expense-receipt' }, async ({ page, step }) => {
  const server = await signedOutServer(page);
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });
  const receipt = '%PDF-1.4 taxi receipt';

  await step('Open Expenses signed out and record 45.00, Taxi to court', async () => {
    await page.goto('/');
    await openSection(page, 'Expenses');
    await recordExpense(page, { amount: '45.00', title: 'Taxi to court' });
  });

  await step('Open it and attach taxi-receipt.pdf', async () => {
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Taxi to court/ }).click();
    await drawer.locator('input[type="file"]').setInputFiles({ name: 'taxi-receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from(receipt) });
    await expect(drawer.getByRole('listitem').filter({ hasText: 'taxi-receipt.pdf' })).toBeVisible();
  });

  await step('Reload, open the expense again, and download the receipt', async () => {
    await page.reload();
    await expect(drawer.getByRole('listitem').filter({ hasText: 'taxi-receipt.pdf' })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), drawer.getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toBe('taxi-receipt.pdf');
    expect(fs.readFileSync(await download.path(), 'utf8')).toBe(receipt);
  });

  await step('Nothing reached the server (this browser chose this device already, MUT-513)', async () => {
    expect(server.requests).toEqual([]);
  });
});

test('Signed out and online, a trip event in two currencies shows the ≈ line; offline it hides', { tag: '@portal.local.fx-line' }, async ({ page, step }) => {
  const server = await signedOutServer(page);
  let online = true;
  await page.context().route(PUBLIC_FX, async (route) => {
    server.requests.push(`GET ${new URL(route.request().url()).pathname}`);
    if (online) await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PUBLIC_FX_SNAPSHOT) });
    else await route.abort('internetdisconnected');
  });

  await step('Record 40.00 USD and 120.00 ILS today', async () => {
    await page.goto('/');
    await openSection(page, 'Expenses');
    await recordExpense(page, { amount: '40.00', title: 'Airport taxi', currency: 'USD' });
    await recordExpense(page, { amount: '120.00', title: 'Hotel night', currency: 'ILS' });
  });

  await step('Create an event from today, Amman trip, with both expenses, and land on it', async () => {
    await openSpecial(page, 'Events');
    await page.getByRole('button', { name: 'New event' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'New event' });
    await drawer.getByLabel('Name').fill('Amman trip');
    await drawer.getByRole('button', { name: 'Next' }).click();
    await expect(drawer.getByText(/2 in these dates/)).toBeVisible();
    await drawer.getByRole('button', { name: 'Add 2' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Amman trip' })).toBeVisible();
  });

  await step('The headline keeps both currencies and the ≈ line says it is at today’s rate', async () => {
    const headline = page.getByRole('group', { name: 'Total spent' });
    await expect(headline).toContainText('$40.00');
    await expect(headline).toContainText('120.00');
    await expect(page.getByText("at today's rate", { exact: false })).toBeVisible();
  });

  await step('Go offline and reload: the ≈ line stays, from the rates this device remembers', async () => {
    online = false;
    await page.reload();
    await expect(page.getByRole('group', { name: 'Total spent' })).toContainText('$40.00');
    await expect(page.getByText("at today's rate", { exact: false })).toBeVisible();
  });

  await step('On a device that remembers no rates, offline: the ≈ line hides and the totals stay', async () => {
    await page.evaluate((key) => localStorage.removeItem(key), FX_MEMORY_KEY);
    await page.reload();
    await expect(page.getByRole('group', { name: 'Total spent' })).toContainText('$40.00');
    await expect(page.getByText(/at today's rate/)).toHaveCount(0);
  });

  await step('Only the public rates reached the server', async () => {
    expect([...new Set(server.requests)]).toEqual(['GET /v1/public/fx-rates']);
  });
});

test('Signed out, log a conversion, reload, and edit it', { tag: '@portal.local.conversion' }, async ({ page, step }) => {
  const server = await signedOutServer(page);
  const table = page.getByRole('table', { name: 'Currency exchange' });

  await step('Open Conversions signed out and log 1000 USD to 3700 ILS', async () => {
    await page.goto('/');
    await openSpecial(page, 'Currency exchange');
    await expect(page.getByRole('heading', { level: 1, name: 'Currency exchange' })).toBeVisible();
    await page.getByRole('button', { name: 'Log exchange' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'Log exchange' });
    await drawer.getByLabel('From amount').fill('1000');
    await drawer.getByLabel('From currency').selectOption('USD');
    await drawer.getByLabel('To amount').fill('3700');
    await drawer.getByLabel('Notes').fill('Rent transfer');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toBeHidden();
    await expect(table.getByRole('row', { name: /Rent transfer/ })).toBeVisible();
  });

  await step('Reload, open it, change the to amount to 3650 and save', async () => {
    await page.reload();
    await table.getByRole('row', { name: /Rent transfer/ }).getByRole('button').first().click();
    const drawer = page.getByRole('dialog', { name: 'Edit exchange' });
    await expect(drawer.getByLabel('To amount')).toHaveValue('3700.00');
    await drawer.getByLabel('To amount').fill('3650');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toBeHidden();
    await expect(table.getByRole('row', { name: /Rent transfer/ })).toContainText('3,650.00');
  });

  await step('Nothing reached the server (this browser chose this device already, MUT-513)', async () => {
    expect(server.requests).toEqual([]);
  });
});

test('Signed out, Documents opens on its empty state, not an error', { tag: '@portal.local.documents-empty' }, async ({ page, step }) => {
  const server = await signedOutServer(page);

  await step('Open Documents signed out', async () => {
    await page.goto('/');
    await openDocuments(page);
  });

  await step('It says there are no documents yet, with no error', async () => {
    await expect(page.getByRole('heading', { name: 'No documents on this profile yet' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(server.requests).toEqual([]);
  });
});

test('Restore an older backup without receipt files: the confirm says which receipts will have no file', { tag: '@portal.local.restore-missing-receipts' }, async ({ page, step }) => {
  await signedOutServer(page);
  let file = '';

  await step('Record an expense, Ink, with a PDF receipt', async () => {
    await page.goto('/');
    await openSection(page, 'Expenses');
    await recordExpense(page, { amount: '30.00', title: 'Ink' });
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Ink/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Edit expense' });
    await drawer.locator('input[type="file"]').setInputFiles({ name: 'ink.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ink') });
    await expect(drawer.getByRole('listitem').filter({ hasText: 'ink.pdf' })).toBeVisible();
    await drawer.getByRole('button', { name: 'Close' }).click();
  });

  await step('Keep only records.json from the download, as an older .json backup holds no receipt files', async () => {
    // MUT-1577: Your data is in Privacy & data; signed out there is no Sign-in & security group
    await openYou(page, 'privacy');
    await youRow(page, 'Your data').click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('dialog').getByRole('button', { name: 'Download my records' }).click();
    const zip = await JSZip.loadAsync(fs.readFileSync(await (await downloading).path()));
    file = `${await (await downloading).path()}.json`;
    fs.writeFileSync(file, await zip.file('records.json')!.async('string'));
  });

  await step('Clear this site\'s data and restore that .json', async () => {
    await clearSiteData(page);
    await page.goto('/');
    // MUT-1577: Your data is in Privacy & data; signed out there is no Sign-in & security group
    await openYou(page, 'privacy');
    await youRow(page, 'Your data').click();
    await page.getByTestId('your-data-file').setInputFiles(file);
  });

  await step('Before anything is replaced, the confirm says the receipt file is missing', async () => {
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText("1 receipt file isn't in this file. That receipt will be restored without its file.");
    await confirm.getByRole('button', { name: 'Replace' }).click();
    await expect(page.getByText('Records restored.')).toBeVisible();
  });

  await step('The expense and its receipt are back; the receipt has no file to download', async () => {
    await openSection(page, 'Expenses');
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Ink/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Edit expense' });
    await expect(drawer.getByRole('listitem').filter({ hasText: 'ink.pdf' })).toBeVisible();
    await drawer.getByRole('button', { name: 'Download' }).click();
    await expect(page.getByText(DOWNLOAD_FAILED)).toBeVisible();
  });
});


test('Signed out, one payment on a client’s page pays two money-owed entries, and it is still there after a reload', { tag: '@portal.local.settle-client' }, async ({ page, step }) => {
  const server = await signedOutServer(page);
  const drawer = page.getByRole('dialog', { name: /Record payment · .*1,500\.00.* left/ });

  async function addOwed(amount: string, title: string, newClient: boolean) {
    await page.getByRole('button', { name: '+ Add income' }).first().click();
    const income = page.getByRole('dialog', { name: 'New income' });
    await income.getByRole('radio', { name: 'Owed' }).click();
    await income.getByLabel('Amount').fill(amount);
    const client = income.getByLabel('Client');
    await client.fill('Ramallah Bakery');
    await income.getByRole('option', { name: newClient ? /Add client.*Ramallah Bakery/ : 'Ramallah Bakery' }).first().click();
    // Add client opens the Add a client form, prefilled with the typed name
    if (newClient) await page.getByRole('dialog', { name: 'Add a client' }).getByRole('button', { name: 'Add', exact: true }).click();
    await expect(client).toHaveValue('Ramallah Bakery');
    await income.getByLabel('What was it for?').fill(title);
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(income).toBeHidden();
  }

  await step('Open the portal signed out and record 900.00 and then 600.00 owed by a new client, Ramallah Bakery', async () => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
    await addOwed('900', 'Menu design', true);
    await addOwed('600', 'Shop sign', false);
  });

  await step('Open the client and choose Record payment, and record the 1,500.00 it offers', async () => {
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Customers' }).click();
    await page.getByRole('main').getByRole('link', { name: 'Ramallah Bakery' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Ramallah Bakery' })).toBeVisible();
    await page.getByTestId('settle-client-open').click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId('settle-client-row')).toHaveCount(2);
    await expect(drawer.getByRole('status')).toHaveText('Covers 2 entries');
    await drawer.getByRole('button', { name: /^Record .*1,500\.00/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('ledger-closing')).toHaveText(/(^|[^\d,])0\.00/);
  });

  await step('Reload the client’s page: the payment is still there and nothing is owed', async () => {
    await page.reload();
    await expect(page.getByTestId('ledger-card').getByTestId('ledger-line').filter({ hasText: /1,500\.00/ })).not.toHaveCount(0);
    await expect(page.getByTestId('ledger-closing')).toHaveText(/(^|[^\d,])0\.00/);
    await expect(page.getByTestId('settle-client-open')).toHaveCount(0);
  });

  await step('Nothing reached the server', async () => {
    expect(server.requests).toEqual([]);
  });
});

test('Signed out, money received earlier is applied to a client’s owed entry from the ledger card, and the rest stays', { tag: '@portal.local.apply-received' }, async ({ page, step }) => {
  const server = await signedOutServer(page);

  async function addIncome(kind: 'Owed' | 'Received', amount: string, title: string | null, newClient: boolean) {
    await page.getByRole('button', { name: '+ Add income' }).first().click();
    const income = page.getByRole('dialog', { name: 'New income' });
    await income.getByRole('radio', { name: kind }).click();
    await income.getByLabel('Amount').fill(amount);
    const client = income.getByLabel('Client');
    if ((await client.inputValue()) === '') {
      await client.fill('Ramallah Bakery');
      await income.getByRole('option', { name: newClient ? /Add client.*Ramallah Bakery/ : 'Ramallah Bakery' }).first().click();
      // Add client opens the Add a client form, prefilled with the typed name
      if (newClient) await page.getByRole('dialog', { name: 'Add a client' }).getByRole('button', { name: 'Add', exact: true }).click();
    }
    await expect(client).toHaveValue('Ramallah Bakery');
    if (title) await income.getByLabel('What was it for?').fill(title);
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(income).toBeHidden();
  }

  await step('Open the portal signed out and record 900.00 owed by a new client, Ramallah Bakery', async () => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
    await addIncome('Owed', '900', 'Menu design', true);
  });

  await step('On the client’s page record 500.00 received, not tied to an entry', async () => {
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Customers' }).click();
    await page.getByRole('main').getByRole('link', { name: 'Ramallah Bakery' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Ramallah Bakery' })).toBeVisible();
    await addIncome('Received', '500', null, false);
    await expect(page.getByTestId('ledger-loose')).toContainText(/500\.00.* not yet applied/);
  });

  await step('Choose Apply: ₪500.00 pays part of the entry', async () => {
    await page.getByTestId('ledger-loose-apply').click();
    const drawer = page.getByRole('dialog', { name: 'Apply received money' });
    await expect(drawer.getByTestId('settle-apply-amount')).toContainText(/500\.00/);
    await expect(drawer.getByTestId('settle-client-outcome')).toHaveText([/500\.00.* now · .*400\.00.* left/]);
    await drawer.getByRole('button', { name: /^Apply .*500\.00/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await step('Reload: the pill is gone and ₪400.00 is still owed; nothing reached the server', async () => {
    await page.reload();
    await expect(page.getByTestId('ledger-card')).toBeVisible();
    await expect(page.getByTestId('ledger-loose')).toHaveCount(0);
    await page.getByTestId('settle-client-open').click();
    await expect(page.getByRole('dialog', { name: /Record payment · .*400\.00.* left/ })).toBeVisible();
    expect(server.requests).toEqual([]);
  });
});

test('Signed out, a bar says the records are on this device only and offers an account, the phone app and Sign in; Dismiss lasts the session (MUT-289)', { tag: '@portal.local.marker' }, async ({ page, step }) => {
  const server = await signedOutServer(page, null, null);
  const bar = page.getByTestId('local-marker');

  await step('Open the portal signed out in Arabic, after choosing this device on the welcome', async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'جرّبها على هذا الجهاز' }).click();
    await expect(page.getByRole('navigation', { name: 'الأقسام' })).toBeVisible();
    await expect(bar).toContainText('محفوظ على هذا الجهاز فقط، وليس على هاتفك');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  await step('Open Income, then come back to Home', async () => {
    await page.getByRole('navigation', { name: 'الأقسام' }).getByRole('link', { name: 'الدخل' }).click();
    await expect(bar).toBeVisible();
    await page.getByRole('navigation', { name: 'الأقسام' }).getByRole('link', { name: 'الرئيسية' }).click();
    await expect(bar).toBeVisible();
  });

  await step('Choose إغلاق (Dismiss) on the bar, then reload', async () => {
    await bar.getByRole('button', { name: 'إغلاق' }).click();
    await expect(bar).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('navigation', { name: 'الأقسام' })).toBeVisible();
    await expect(bar).toHaveCount(0);
  });

  await step('Open the portal in a new session', async () => {
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(bar).toBeVisible();
  });

  await step('Choose أنشئ حسابًا (Create an account) on the bar', async () => {
    // Only the welcome's first-visit check of /v1/me reached the server before this click
    expect(server.requests).toEqual(['GET /v1/me']);
    await bar.getByRole('link', { name: 'أنشئ حسابًا' }).click();
    await expect(page).toHaveURL(/\/signup/);
  });
});
